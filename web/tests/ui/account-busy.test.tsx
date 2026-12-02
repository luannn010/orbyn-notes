import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { AccountService, AccountSession } from "../../src/domain/contracts";
import { AccountView } from "../../src/ui/AccountView";

describe("sign-in pending state", () => {
  it.each(["success", "failure"] as const)("exposes busy until %s", async (outcome) => {
    let resolve!: (session: AccountSession) => void;
    let reject!: (error: Error) => void;
    const pending = new Promise<AccountSession>((ok, fail) => { resolve = ok; reject = fail; });
    const signIn = vi.fn(() => pending);
    const onSession = vi.fn();
    render(<AccountView service={{ signIn } as unknown as AccountService} onSession={onSession} />);
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "person@example.org" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "password" } });
    const form = screen.getByLabelText("Email").closest("form")!;
    expect(form).not.toHaveAttribute("aria-busy", "true");
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(signIn).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "Please wait…" })).toBeDisabled();
    expect(form).toHaveAttribute("aria-busy", "true");
    if (outcome === "success") resolve({} as AccountSession);
    else reject(new Error("Couldn’t connect. Try again."));
    await waitFor(() => expect(form).toHaveAttribute("aria-busy", "false"));
    if (outcome === "success") expect(onSession).toHaveBeenCalledOnce();
    else expect(screen.getByRole("alert")).toHaveTextContent("Couldn’t connect");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("heading", { name: "Orbyn Notes" })).toBeInTheDocument();
  });
});
