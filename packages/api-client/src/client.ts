import type {
  ActivityDto, AiJobDto, AiProviderStatusDto, ApiErrorBody, CommentDto, CreateAiJobInput, CreateCommentInput, CreateExportInput,
  CreateProjectInput, ErrorCode, ExportJobDto, InviteMemberInput, MediaAssetDto, MemberDto, NotificationDto, Page, ProjectDto,
  ProjectVersionDto, Role, SaveVersionInput, SessionDto, SignUpInput, UpdateMediaInput, UpdateProjectInput, UploadSessionDto, UserDto, WorkspaceDto,
} from "@forma/shared";

export class ApiClientError extends Error {
  constructor(readonly status: number, readonly code: ErrorCode | "NETWORK", message: string, readonly details?: unknown) {
    super(message);
    this.name = "ApiClientError";
  }
  /** Network failures and 5xx/408/429 are worth retrying; 4xx are not. */
  get retryable(): boolean {
    return this.code === "NETWORK" || this.status >= 500 || this.status === 408 || this.status === 429;
  }
}

export interface ClientOptions {
  /** e.g. "/api" (web, same-origin proxy) or "https://api.forma.app" (mobile/desktop). */
  baseUrl: string;
  client: "web" | "mobile" | "desktop";
  /** Bearer token provider (mobile/desktop). Web relies on the HttpOnly cookie. */
  getToken?: () => string | null | undefined | Promise<string | null | undefined>;
  fetch?: typeof fetch;
  /** Called on 401 so apps can route to sign-in. */
  onUnauthenticated?: () => void;
}

type Query = Record<string, string | number | boolean | undefined | null>;

export class FormaClient {
  constructor(readonly opts: ClientOptions) {}

  async request<T>(method: string, path: string, opts: { body?: unknown; query?: Query; raw?: BodyInit; signal?: AbortSignal; headers?: Record<string, string>; keepalive?: boolean } = {}): Promise<T> {
    const url = new URL(this.opts.baseUrl.replace(/\/$/, "") + path, "http://placeholder");
    for (const [k, v] of Object.entries(opts.query ?? {})) if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, String(v));
    const headers: Record<string, string> = { "X-Forma-Client": this.opts.client, ...opts.headers };
    const token = await this.opts.getToken?.();
    if (token) headers.Authorization = `Bearer ${token}`;
    let body: BodyInit | undefined = opts.raw;
    if (opts.body !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(opts.body);
    }
    const target = /^https?:/.test(this.opts.baseUrl) ? url.toString() : url.pathname + url.search;
    let res: Response;
    try {
      res = await (this.opts.fetch ?? fetch)(target, { method, headers, body, signal: opts.signal, keepalive: opts.keepalive, credentials: this.opts.client === "web" ? "include" : "omit" });
    } catch (e) {
      if ((e as Error).name === "AbortError") throw e;
      throw new ApiClientError(0, "NETWORK", "Could not reach FORMA. Check your connection and try again.");
    }
    if (res.status === 204) return undefined as T;
    const text = await res.text();
    const json = text ? (() => { try { return JSON.parse(text); } catch { return undefined; } })() : undefined;
    if (!res.ok) {
      const err = (json as ApiErrorBody | undefined)?.error;
      // The FORMA API always answers with an error envelope. A bare 404 or 5xx
      // comes from a proxy in front of it: the server isn't deployed, configured or awake.
      if (!err && (res.status === 404 || res.status >= 500))
        throw new ApiClientError(res.status, "NETWORK", `Can't reach the FORMA server (${res.status}). It may be starting up or not set up yet — try again in a minute.`);
      if (res.status === 401) this.opts.onUnauthenticated?.();
      throw new ApiClientError(res.status, err?.code ?? (res.status >= 500 ? "INTERNAL" : "VALIDATION_FAILED"), err?.message ?? `Request failed (${res.status})`, err?.details);
    }
    return json as T;
  }

  // ── auth ──────────────────────────────────────────────────────────
  signUp = (input: SignUpInput) => this.request<SessionDto>("POST", "/auth/signup", { body: input });
  signIn = (email: string, password: string) => this.request<SessionDto>("POST", "/auth/signin", { body: { email, password } });
  signOut = () => this.request<void>("POST", "/auth/signout");
  me = () => this.request<{ user: UserDto; workspaces: WorkspaceDto[] }>("GET", "/auth/me");
  sessions = () => this.request<Array<{ id: string; client: string; userAgent: string | null; lastUsedAt: string; current: boolean }>>("GET", "/auth/sessions");
  revokeSession = (id: string) => this.request<void>("DELETE", `/auth/sessions/${id}`);

  // ── workspaces & team ─────────────────────────────────────────────
  workspaces = () => this.request<WorkspaceDto[]>("GET", "/workspaces");
  workspace = (wid: string) => this.request<WorkspaceDto>("GET", `/workspaces/${wid}`);
  createWorkspace = (name: string) => this.request<WorkspaceDto>("POST", "/workspaces", { body: { name } });
  members = (wid: string) => this.request<MemberDto[]>("GET", `/workspaces/${wid}/members`);
  invite = (wid: string, input: InviteMemberInput) => this.request<{ id: string; email: string; role: Role; token: string; expiresAt: string }>("POST", `/workspaces/${wid}/invites`, { body: input });
  invites = (wid: string) => this.request<Array<{ id: string; email: string; role: Role; expiresAt: string }>>("GET", `/workspaces/${wid}/invites`);
  revokeInvite = (wid: string, id: string) => this.request<void>("DELETE", `/workspaces/${wid}/invites/${id}`);
  previewInvite = (token: string) => this.request<{ workspaceName: string; invitedBy: string; role: Role; email: string }>("GET", `/invites/${token}`);
  acceptInvite = (token: string) => this.request<{ workspaceId: string }>("POST", `/invites/${token}/accept`);
  setMemberRole = (wid: string, uid: string, role: Role) => this.request<{ userId: string; role: Role }>("PATCH", `/workspaces/${wid}/members/${uid}`, { body: { role } });
  removeMember = (wid: string, uid: string) => this.request<void>("DELETE", `/workspaces/${wid}/members/${uid}`);
  activity = (wid: string, cursor?: string) => this.request<Page<ActivityDto>>("GET", `/workspaces/${wid}/activity`, { query: { cursor } });

  // ── projects ──────────────────────────────────────────────────────
  projects = (wid: string, q: Query = {}) => this.request<Page<ProjectDto>>("GET", `/workspaces/${wid}/projects`, { query: q });
  createProject = (wid: string, input: CreateProjectInput) => this.request<ProjectDto>("POST", `/workspaces/${wid}/projects`, { body: input });
  project = (pid: string) => this.request<ProjectDto>("GET", `/projects/${pid}`);
  updateProject = (pid: string, input: UpdateProjectInput) => this.request<ProjectDto>("PATCH", `/projects/${pid}`, { body: input });
  deleteProject = (pid: string) => this.request<void>("DELETE", `/projects/${pid}`);
  versions = (pid: string) => this.request<Page<ProjectVersionDto>>("GET", `/projects/${pid}/versions`);
  version = (pid: string, n: number | "head") => this.request<ProjectVersionDto & { document: Record<string, unknown> }>("GET", `/projects/${pid}/versions/${n}`);
  /** `keepalive` lets a save started during page unload complete in the background. */
  saveVersion = (pid: string, input: SaveVersionInput, opts: { keepalive?: boolean } = {}) =>
    this.request<ProjectVersionDto>("POST", `/projects/${pid}/versions`, { body: input, keepalive: opts.keepalive });

  // ── media ─────────────────────────────────────────────────────────
  media = (wid: string, q: Query = {}) => this.request<Page<MediaAssetDto>>("GET", `/workspaces/${wid}/media`, { query: q });
  asset = (id: string) => this.request<MediaAssetDto>("GET", `/media/${id}`);
  updateAsset = (id: string, input: UpdateMediaInput) => this.request<MediaAssetDto>("PATCH", `/media/${id}`, { body: input });
  deleteAsset = (id: string) => this.request<void>("DELETE", `/media/${id}`);
  downloadUrl = (id: string) => this.request<{ url: string }>("GET", `/media/${id}/download`);
  waveformUrl = (id: string) => this.request<{ url: string }>("GET", `/media/${id}/waveform`);
  folders = (wid: string) => this.request<Array<{ id: string; name: string; parentId: string | null; count: number }>>("GET", `/workspaces/${wid}/folders`);
  createFolder = (wid: string, name: string, parentId?: string) => this.request<{ id: string; name: string }>("POST", `/workspaces/${wid}/folders`, { body: { name, parentId } });
  collections = (wid: string) => this.request<Array<{ id: string; name: string; count: number }>>("GET", `/workspaces/${wid}/collections`);
  createCollection = (wid: string, name: string) => this.request<{ id: string; name: string }>("POST", `/workspaces/${wid}/collections`, { body: { name } });
  addToCollection = (cid: string, assetIds: string[]) => this.request<{ added: number }>("POST", `/collections/${cid}/items`, { body: { assetIds } });

  // ── uploads (low level; see Uploader) ─────────────────────────────
  createUpload = (wid: string, input: { fileName: string; sizeBytes: number; mimeType: string; projectId?: string; folderId?: string; partSizeBytes?: number }) =>
    this.request<UploadSessionDto>("POST", `/workspaces/${wid}/uploads`, { body: input });
  uploadStatus = (id: string) => this.request<UploadSessionDto>("GET", `/uploads/${id}`);
  uploadPart = (id: string, n: number, data: BodyInit, signal?: AbortSignal) =>
    this.request<{ partNumber: number; etag: string }>("PUT", `/uploads/${id}/parts/${n}`, { raw: data, signal, headers: { "Content-Type": "application/octet-stream" } });
  completeUpload = (id: string) => this.request<MediaAssetDto>("POST", `/uploads/${id}/complete`);
  abortUpload = (id: string) => this.request<void>("DELETE", `/uploads/${id}`);

  // ── exports ───────────────────────────────────────────────────────
  createExport = (pid: string, input: Omit<CreateExportInput, "projectId">) => this.request<ExportJobDto>("POST", `/projects/${pid}/exports`, { body: input });
  /** Full-resolution server render of a photo's saved edit. */
  createPhotoExport = (pid: string, input: { assetId: string; format?: "jpeg" | "png" | "webp" | "tiff"; quality?: number; bitDepth?: 8 | 16; maxEdge?: number }) =>
    this.request<ExportJobDto>("POST", `/projects/${pid}/photo-exports`, { body: input });
  exports = (pid: string) => this.request<ExportJobDto[]>("GET", `/projects/${pid}/exports`);
  exportJob = (id: string) => this.request<ExportJobDto & { warnings: string[] }>("GET", `/exports/${id}`);
  cancelExport = (id: string) => this.request<ExportJobDto>("POST", `/exports/${id}/cancel`);

  // ── AI ────────────────────────────────────────────────────────────
  aiProviders = () => this.request<AiProviderStatusDto[]>("GET", "/ai/providers");
  aiUsage = (wid: string) => this.request<{ used: number; limit: number; periodStart: string }>("GET", `/workspaces/${wid}/ai/usage`);
  createAiJob = (wid: string, input: Partial<CreateAiJobInput> & Pick<CreateAiJobInput, "operation"> & { allowDemo?: boolean }) =>
    this.request<AiJobDto>("POST", `/workspaces/${wid}/ai/jobs`, { body: { params: {}, ...input } });
  aiJobs = (wid: string, cursor?: string) => this.request<Page<AiJobDto>>("GET", `/workspaces/${wid}/ai/jobs`, { query: { cursor } });
  aiJob = (id: string) => this.request<AiJobDto & { resultText: string | null }>("GET", `/ai/jobs/${id}`);
  decideAiJob = (id: string, decision: "ACCEPTED" | "REJECTED") => this.request<AiJobDto>("POST", `/ai/jobs/${id}/decision`, { body: { decision } });
  retryAiJob = (id: string) => this.request<AiJobDto>("POST", `/ai/jobs/${id}/retry`);

  // ── collaboration ─────────────────────────────────────────────────
  comments = (pid: string, assetId?: string) => this.request<CommentDto[]>("GET", `/projects/${pid}/comments`, { query: { assetId } });
  addComment = (pid: string, input: CreateCommentInput) => this.request<CommentDto>("POST", `/projects/${pid}/comments`, { body: input });
  updateComment = (id: string, input: { body?: string; resolved?: boolean }) => this.request<CommentDto>("PATCH", `/comments/${id}`, { body: input });
  deleteComment = (id: string) => this.request<void>("DELETE", `/comments/${id}`);
  approvals = (pid: string) => this.request<Array<{ userId: string; name: string; status: string; note: string | null; version: number; createdAt: string }>>("GET", `/projects/${pid}/approvals`);
  setApproval = (pid: string, status: "PENDING" | "APPROVED" | "CHANGES_REQUESTED", note?: string) => this.request<{ status: string; version: number }>("POST", `/projects/${pid}/approvals`, { body: { status, note } });
  createReviewLink = (pid: string, expiresInDays = 14) => this.request<{ id: string; token: string; expiresAt: string }>("POST", `/projects/${pid}/review-links`, { body: { expiresInDays } });
  review = (token: string) => this.request<{ project: ProjectDto; media: MediaAssetDto[]; comments: CommentDto[]; allowComments: boolean }>("GET", `/review/${token}`);

  // ── notifications & billing ───────────────────────────────────────
  notifications = (cursor?: string) => this.request<Page<NotificationDto> & { unread: number }>("GET", "/notifications", { query: { cursor } });
  readNotification = (id: string) => this.request<void>("POST", `/notifications/${id}/read`);
  readAllNotifications = () => this.request<void>("POST", "/notifications/read-all");
  plans = () => this.request<Array<{ id: string; name: string; priceMonthly: number; storageGb: number; aiJobs: number; seats: number; features: string[] }>>("GET", "/billing/plans");
  subscription = (wid: string) => this.request<{ plan: string; status: string; paymentsConfigured: boolean }>("GET", `/workspaces/${wid}/subscription`);
  checkout = (wid: string) => this.request<{ url: string }>("POST", `/workspaces/${wid}/checkout`);
}
