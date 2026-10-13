import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { firmLabel, withFirmName } from "./labels";
import { useWorkspaceName, WorkspaceProvider } from "./workspace-context";

function Probe() {
  const name = useWorkspaceName();
  return <p>{firmLabel(name, "Backed")}</p>;
}

afterEach(() => vi.unstubAllGlobals());

describe("firm labels", () => {
  it("puts the workspace name in front of the suffix", () => {
    expect(firmLabel("Anacapa Partners", "Backed")).toBe("Anacapa Partners Backed");
  });

  it("drops the name rather than guessing one before the workspace loads", () => {
    expect(firmLabel(null, "Backed")).toBe("Backed");
  });

  it("fills only labels marked with {firm}", () => {
    expect(withFirmName("{firm} Invested", "ABC Capital")).toBe("ABC Capital Invested");
    expect(withFirmName("{firm} Invested", null)).toBe("Invested");
    expect(withFirmName("Searching", "ABC Capital")).toBe("Searching");
  });
});

describe("WorkspaceProvider", () => {
  it("shows the workspace the API reports", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ id: "1", name: "ABC Capital", slug: "abc-capital" }) }));
    render(<WorkspaceProvider><Probe /></WorkspaceProvider>);

    expect(await screen.findByText("ABC Capital Backed")).toBeInTheDocument();
  });

  it("keeps the neutral label when the workspace can't be read", async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error("down"));
    vi.stubGlobal("fetch", fetchMock);
    render(<WorkspaceProvider><Probe /></WorkspaceProvider>);

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(screen.getByText("Backed")).toBeInTheDocument();
  });
});
