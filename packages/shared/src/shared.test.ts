import { describe, expect, it } from "vitest";
import { can, canAssignRole, formatBytes, formatTimecode, signUpInput, saveVersionInput, ROLES } from "./index";

describe("permissions", () => {
  it("owner has every permission, viewer can only view", () => {
    expect(can("OWNER", "workspace.billing")).toBe(true);
    expect(can("VIEWER", "project.view")).toBe(true);
    expect(can("VIEWER", "project.edit")).toBe(false);
    expect(can("VIEWER", "review.comment")).toBe(false);
  });
  it("reviewers can comment and approve but not edit", () => {
    expect(can("REVIEWER", "review.approve")).toBe(true);
    expect(can("REVIEWER", "media.upload")).toBe(false);
  });
  it("admins cannot touch billing", () => {
    expect(can("ADMIN", "workspace.billing")).toBe(false);
    expect(can("ADMIN", "members.manage")).toBe(true);
  });
  it("role assignment never escalates", () => {
    expect(canAssignRole("ADMIN", "OWNER")).toBe(false);
    expect(canAssignRole("OWNER", "OWNER")).toBe(true);
    expect(canAssignRole("ADMIN", "EDITOR")).toBe(true);
    expect(canAssignRole("EDITOR", "VIEWER")).toBe(false); // editors cannot manage members
    for (const r of ROLES) expect(canAssignRole("VIEWER", r)).toBe(false);
  });
});

describe("schemas", () => {
  it("normalises email and enforces password policy", () => {
    const ok = signUpInput.parse({ name: "Ana", email: "  Ana@Example.COM ", password: "longpassword1" });
    expect(ok.email).toBe("ana@example.com");
    expect(signUpInput.safeParse({ name: "A", email: "a@b.co", password: "short1" }).success).toBe(false);
    expect(signUpInput.safeParse({ name: "A", email: "a@b.co", password: "nonumbersatall" }).success).toBe(false);
  });
  it("version saves require a base version", () => {
    expect(saveVersionInput.safeParse({ document: {}, client: "web" }).success).toBe(false);
    expect(saveVersionInput.safeParse({ baseVersion: 0, document: {}, client: "web" }).success).toBe(true);
  });
});

describe("formatting", () => {
  it("formats bytes", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(5 * 1024 ** 3)).toBe("5.0 GB");
  });
  it("formats timecode", () => {
    expect(formatTimecode(0)).toBe("00:00:00:00");
    expect(formatTimecode(84.32, 25)).toBe("00:01:24:08");
    expect(formatTimecode(3661.5, 24)).toBe("01:01:01:12");
  });
});
