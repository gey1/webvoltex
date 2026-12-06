import { describe, expect, it } from "vitest";
import { authRedirectUrl, routerBasename } from "@/lib/publicBase";

describe("public base", () => {
  it("leaves the router at the origin root when Vite base is /", () => {
    expect(routerBasename("/")).toBeUndefined();
  });

  it("strips the trailing slash for a project-site base", () => {
    expect(routerBasename("/webvoltex/")).toBe("/webvoltex");
  });

  it("keeps email redirects on the origin for root hosting", () => {
    expect(authRedirectUrl("https://webvoltex.lovable.app", "/")).toBe("https://webvoltex.lovable.app");
  });

  it("includes the project path for GitHub Pages", () => {
    expect(authRedirectUrl("https://gey1.github.io", "/webvoltex/")).toBe("https://gey1.github.io/webvoltex/");
  });
});
