import { ApiClientError } from "@forma/api-client";
import type { PhotoEdit } from "@forma/image-engine";
import { mergeDocuments, parseDocument, setPhotoEdit, type ProjectDocument } from "@forma/project-core";
import { api } from "./api";

/**
 * Keeps one project's document in sync from mobile: load head, save new
 * versions, and on a version conflict merge three-way against the server head
 * (other photos and the timeline are preserved) before retrying.
 */
export class MobileProjectDoc {
  private base: { number: number; doc: ProjectDocument } | null = null;

  constructor(readonly projectId: string) {}

  async load(): Promise<ProjectDocument> {
    const v = await api.version(this.projectId, "head");
    this.base = { number: v.number, doc: parseDocument(v.document) };
    return this.base.doc;
  }

  get doc() {
    return this.base?.doc ?? null;
  }

  /** Saves a photo edit; returns true if a concurrent edit had to be merged. */
  async savePhotoEdit(assetId: string, edit: PhotoEdit): Promise<{ merged: boolean; version: number }> {
    if (!this.base) await this.load();
    let ours = setPhotoEdit(this.base!.doc, assetId, edit);
    let merged = false;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const v = await api.saveVersion(this.projectId, { baseVersion: this.base!.number, document: ours as unknown as Record<string, unknown>, client: "mobile", message: "Mobile edit" });
        this.base = { number: v.number, doc: ours };
        return { merged, version: v.number };
      } catch (e) {
        if (!(e instanceof ApiClientError) || e.code !== "VERSION_CONFLICT") throw e;
        const head = (e.details as { head: { number: number; document: unknown } }).head;
        const theirs = parseDocument(head.document);
        ours = mergeDocuments(this.base!.doc, ours, theirs).merged;
        this.base = { number: head.number, doc: theirs };
        merged = true;
      }
    }
    throw new Error("Could not save after repeated conflicts — try again");
  }
}
