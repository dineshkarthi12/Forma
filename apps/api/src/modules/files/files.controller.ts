import { Controller, Get, Inject, Param, Query, Req, Res } from "@nestjs/common";
import { verifySignedKey, type StorageAdapter } from "@forma/storage";
import type { Request, Response } from "express";
import { Public } from "../../common/auth";
import { ApiError } from "../../common/errors";
import { STORAGE } from "../../common/storage.provider";
import { CONFIG, type AppConfig } from "../../config";

/**
 * Serves objects from filesystem storage through HMAC-signed, expiring URLs
 * (S3 deployments hand out presigned S3 URLs instead and never hit this route).
 * Supports HTTP Range so video can seek.
 */
@Controller("files")
export class FilesController {
  constructor(@Inject(STORAGE) private storage: StorageAdapter, @Inject(CONFIG) private config: AppConfig) {}

  @Public()
  @Get("*key")
  async serve(@Param("key") keyParam: string | string[], @Query() q: Record<string, string>, @Req() req: Request, @Res() res: Response) {
    const key = Array.isArray(keyParam) ? keyParam.join("/") : keyParam;
    const exp = Number(q.exp);
    const dl = q.dl ?? "";
    if (!this.config.FILE_SIGNING_SECRET || !q.sig || !verifySignedKey(this.config.FILE_SIGNING_SECRET, key, exp, q.sig, dl))
      throw new ApiError("FORBIDDEN", "This link is invalid or has expired");
    const head = await this.storage.head(key);
    if (!head) throw new ApiError("NOT_FOUND", "File not found");
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "");
    let range: { start: number; end?: number } | undefined;
    if (m && (m[1] || m[2])) {
      range = m[1] ? { start: Number(m[1]), end: m[2] ? Number(m[2]) : undefined } : { start: Math.max(0, head.size - Number(m[2])) };
      if (range.start >= head.size) {
        res.status(416).setHeader("Content-Range", `bytes */${head.size}`).end();
        return;
      }
    }
    const obj = await this.storage.get(key, range);
    res.setHeader("Content-Type", obj.contentType ?? "application/octet-stream");
    res.setHeader("Accept-Ranges", "bytes");
    res.setHeader("Cache-Control", "private, max-age=300");
    res.setHeader("X-Content-Type-Options", "nosniff");
    if (dl) res.setHeader("Content-Disposition", `attachment; filename="${dl.replace(/["\r\n]/g, "")}"`);
    if (obj.range) {
      res.status(206);
      res.setHeader("Content-Range", `bytes ${obj.range.start}-${obj.range.end}/${obj.range.total}`);
      res.setHeader("Content-Length", String(obj.range.end - obj.range.start + 1));
    } else res.setHeader("Content-Length", String(obj.size));
    obj.body.pipe(res);
  }
}
