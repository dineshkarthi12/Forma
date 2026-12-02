import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Put, Req } from "@nestjs/common";
import { parseCube } from "@forma/color-engine";
import { randomUUID } from "node:crypto";
import { MAX_UPLOAD_BYTES, createUploadInput, mediaKindForMime, type MediaKind, type UploadSessionDto } from "@forma/shared";
import type { StorageAdapter } from "@forma/storage";
import type { Request } from "express";
import { text } from "node:stream/consumers";
import { AccessService } from "../../common/access.service";
import { ActivityService } from "../../common/activity.service";
import { CurrentUser, type AuthUser } from "../../common/auth";
import { ApiError, notFound } from "../../common/errors";
import { PrismaService } from "../../common/prisma.service";
import { assetDto, makeSigner } from "../../common/serialize";
import { STORAGE } from "../../common/storage.provider";
import { parse } from "../../common/zod";
import { CONFIG, type AppConfig } from "../../config";
import { QueueService } from "../../jobs/queue.service";
import { WorkspacesService } from "../workspaces/workspaces.service";

const safeName = (n: string) => n.normalize("NFKD").replace(/[^\w.-]+/g, "_").replace(/^[._]+/, "").slice(-120).toLowerCase() || "file";
const extOf = (n: string) => n.toLowerCase().split(".").pop() ?? "";

@Controller()
export class UploadsController {
  constructor(
    @Inject(PrismaService) private prisma: PrismaService,
    @Inject(AccessService) private access: AccessService,
    @Inject(ActivityService) private activity: ActivityService,
    @Inject(WorkspacesService) private workspaces: WorkspacesService,
    @Inject(QueueService) private queues: QueueService,
    @Inject(STORAGE) private storage: StorageAdapter,
    @Inject(CONFIG) private config: AppConfig,
  ) {}

  private dto(s: { id: string; partSizeBytes: number; partCount: number; status: string; expiresAt: Date }, parts: number[]): UploadSessionDto {
    return { id: s.id, partSizeBytes: s.partSizeBytes, partCount: s.partCount, receivedParts: parts.sort((a, b) => a - b), status: s.status as UploadSessionDto["status"], expiresAt: s.expiresAt.toISOString() };
  }

  private async session(user: AuthUser, id: string) {
    const s = await this.prisma.uploadSession.findUnique({ where: { id }, include: { parts: { select: { partNumber: true, etag: true, size: true } } } });
    if (!s || s.userId !== user.id) throw notFound("Upload");
    return s;
  }

  @Post("workspaces/:wid/uploads")
  async create(@CurrentUser() user: AuthUser, @Param("wid") wid: string, @Body() body: unknown) {
    await this.access.require(user.id, wid, "media.upload");
    const input = parse(createUploadInput, body);
    const declaredKind: MediaKind | null = mediaKindForMime(input.mimeType) ?? (extOf(input.fileName) === "cube" ? "LUT" : null);
    if (!declaredKind) throw new ApiError("UNSUPPORTED_MEDIA_TYPE", `${input.mimeType || "This file type"} is not supported`);
    if (input.sizeBytes > MAX_UPLOAD_BYTES[declaredKind])
      throw new ApiError("PAYLOAD_TOO_LARGE", `${declaredKind.toLowerCase()} files are limited to ${Math.round(MAX_UPLOAD_BYTES[declaredKind] / 1024 ** 2)} MB`);
    if ((await this.workspaces.remainingBytes(wid)) < BigInt(input.sizeBytes))
      throw new ApiError("QUOTA_EXCEEDED", "Not enough storage left in this workspace");
    if (input.projectId) {
      const p = await this.prisma.project.findFirst({ where: { id: input.projectId, workspaceId: wid, deletedAt: null } });
      if (!p) throw notFound("Project");
    }
    const partCount = Math.max(1, Math.ceil(input.sizeBytes / input.partSizeBytes));
    if (partCount > 10000) throw new ApiError("VALIDATION_FAILED", "Too many parts; use a larger part size");
    const key = `${wid}/originals/${randomUUID().replace(/-/g, "")}/${safeName(input.fileName)}`;
    const token = await this.storage.beginMultipart(key, input.mimeType);
    const s = await this.prisma.uploadSession.create({
      data: {
        workspaceId: wid, userId: user.id, projectId: input.projectId, folderId: input.folderId, fileName: input.fileName,
        declaredMime: input.mimeType, sizeBytes: BigInt(input.sizeBytes), partSizeBytes: input.partSizeBytes, partCount,
        storageKey: key, storageToken: token, expiresAt: new Date(Date.now() + 24 * 3600_000),
      },
    });
    return this.dto(s, []);
  }

  @Get("uploads/:id")
  async status(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    const s = await this.session(user, id);
    return this.dto(s, s.parts.map((p) => p.partNumber));
  }

  /** Raw bytes of one part. Idempotent: re-sending a part replaces it. */
  @Put("uploads/:id/parts/:n")
  async putPart(@CurrentUser() user: AuthUser, @Param("id") id: string, @Param("n") n: string, @Req() req: Request) {
    const s = await this.session(user, id);
    if (s.status !== "OPEN" || s.expiresAt < new Date()) throw new ApiError("CONFLICT", "This upload is no longer open");
    const partNumber = Number(n);
    if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > s.partCount) throw new ApiError("VALIDATION_FAILED", "Invalid part number");
    const body = req.body as unknown;
    if (!Buffer.isBuffer(body)) throw new ApiError("VALIDATION_FAILED", "Send the part as application/octet-stream");
    const expected = partNumber < s.partCount ? s.partSizeBytes : Number(s.sizeBytes) - s.partSizeBytes * (s.partCount - 1);
    if (body.length !== expected) throw new ApiError("VALIDATION_FAILED", `Part ${partNumber} must be ${expected} bytes (got ${body.length})`);
    const part = await this.storage.putPart(s.storageKey, s.storageToken, partNumber, body);
    await this.prisma.uploadPart.upsert({
      where: { sessionId_partNumber: { sessionId: id, partNumber } },
      create: { sessionId: id, partNumber, etag: part.etag, size: part.size },
      update: { etag: part.etag, size: part.size },
    });
    return { partNumber, etag: part.etag };
  }

  @Post("uploads/:id/complete")
  async complete(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    const s = await this.session(user, id);
    if (s.status !== "OPEN") throw new ApiError("CONFLICT", "This upload is no longer open");
    await this.access.require(user.id, s.workspaceId, "media.upload");
    const have = new Set(s.parts.map((p) => p.partNumber));
    const missing = Array.from({ length: s.partCount }, (_, i) => i + 1).filter((p) => !have.has(p));
    if (missing.length) throw new ApiError("VALIDATION_FAILED", `Missing parts: ${missing.slice(0, 20).join(", ")}`, { missing });
    const info = await this.storage.completeMultipart(s.storageKey, s.storageToken, s.parts);
    if (BigInt(info.size) !== s.sizeBytes) {
      await this.storage.delete(s.storageKey);
      throw new ApiError("VALIDATION_FAILED", "Assembled size does not match the declared size");
    }

    // Never trust the client's declared type: sniff the file signature.
    const head = await this.storage.get(s.storageKey, { start: 0, end: Math.min(info.size, 4100) - 1 });
    const chunks: Buffer[] = [];
    for await (const c of head.body) chunks.push(c as Buffer);
    const { fileTypeFromBuffer } = await import("file-type");
    const sniffed = await fileTypeFromBuffer(Buffer.concat(chunks));
    let mime = sniffed?.mime as string | undefined;
    let kind: MediaKind | null = mime ? mediaKindForMime(mime) : null;
    if (!sniffed && extOf(s.fileName) === "cube" && info.size <= MAX_UPLOAD_BYTES.LUT) {
      try {
        parseCube(await text((await this.storage.get(s.storageKey)).body));
        kind = "LUT";
        mime = "text/plain";
      } catch {
        kind = null;
      }
    }
    // file-type reports some TIFF-based RAW formats as image/tiff; trust the RAW extension only in that case.
    if (mime === "image/tiff" && ["cr2", "nef", "arw", "dng", "orf", "rw2", "raf"].includes(extOf(s.fileName))) kind = "RAW";
    // DNG is TIFF-based and is sometimes sniffed as another RAW flavour; the container is still DNG.
    if (kind === "RAW" && extOf(s.fileName) === "dng") mime = "image/x-adobe-dng";
    if (!kind || !mime) {
      await this.storage.delete(s.storageKey);
      await this.prisma.uploadSession.update({ where: { id }, data: { status: "ABORTED" } });
      throw new ApiError("UNSUPPORTED_MEDIA_TYPE", "The file's contents do not match a supported format");
    }

    const asset = await this.prisma.$transaction(async (tx) => {
      const a = await tx.mediaAsset.create({
        data: {
          workspaceId: s.workspaceId, projectId: s.projectId, folderId: s.folderId, name: s.fileName, kind, mimeType: mime!,
          sizeBytes: BigInt(info.size), originalKey: s.storageKey, uploadedById: user.id, status: kind === "LUT" ? "READY" : "PROCESSING",
        },
        include: { metadata: true, tags: { include: { tag: true } } },
      });
      await tx.uploadSession.update({ where: { id }, data: { status: "COMPLETED", assetId: a.id } });
      return a;
    });
    await this.workspaces.addUsage(s.workspaceId, info.size);
    if (kind !== "LUT") await this.queues.enqueueMedia({ assetId: asset.id });
    await this.activity.log(s.workspaceId, user.id, "media.uploaded", "media", asset.id, { name: asset.name, kind });
    this.activity.emit({ type: "media.updated", workspaceId: s.workspaceId, assetId: asset.id, status: asset.status, projectId: asset.projectId });
    return assetDto(asset, makeSigner(this.storage, this.config.SIGNED_URL_TTL_SEC));
  }

  @HttpCode(204)
  @Delete("uploads/:id")
  async abort(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    const s = await this.session(user, id);
    if (s.status !== "OPEN") return;
    await this.storage.abortMultipart(s.storageKey, s.storageToken);
    await this.prisma.uploadSession.update({ where: { id }, data: { status: "ABORTED" } });
  }
}
