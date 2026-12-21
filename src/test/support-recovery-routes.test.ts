import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  create: vi.fn(), add: vi.fn(), escalate: vi.fn(), get: vi.fn(), respond: vi.fn(),
}));
vi.mock("@/lib/identity/auth", () => ({ requireAuthApi: async () => ({ id: "user-1", email: "test@example.com", name: "Test" }) }));
vi.mock("@/lib/platform/net", () => ({ isSameOriginMutation: () => true }));
vi.mock("@/lib/platform/rate-limit", () => ({ supportMessageRateLimiter: async () => ({ allowed: true }) }));
vi.mock("@/lib/platform/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn() } }));
vi.mock("@/lib/support/ai-support", () => ({ respondToTicket: mocks.respond }));
vi.mock("@/lib/support/support-tickets", () => ({
  createTicket: mocks.create, addCustomerMessage: mocks.add, escalateTicket: mocks.escalate,
  getTicketForUser: mocks.get, isValidTicketBody: (value: unknown) => typeof value === "string" && value.length >= 2,
  getThread: vi.fn(), listTicketsForUser: vi.fn(), TicketClosedError: class TicketClosedError extends Error {},
}));
import { POST as create } from "@/app/api/support/tickets/route";
import { POST as reply } from "@/app/api/support/tickets/[id]/route";
const id = "11111111-1111-4111-8111-111111111111";
const request = () => new NextRequest("https://example.test/api/support/tickets", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: "My order is missing" }) });
const params = { params: Promise.resolve({ id }) };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.create.mockResolvedValue({ ticket: { id } });
  mocks.get.mockResolvedValue({ id, status: "open", channel: "chat" });
  mocks.add.mockResolvedValue(undefined);
  mocks.escalate.mockResolvedValue(undefined);
  mocks.respond.mockRejectedValue(new Error("assistant unavailable"));
});
describe("saved support messages when the assistant fails", () => {
  it("keeps a new ticket and hands it to a person", async () => {
    const response = await create(request());
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body).toMatchObject({ ok: true, ticketId: id, status: "escalated" });
    expect(mocks.escalate).toHaveBeenCalledWith(id);
  });
  it("does not falsely claim a handover if escalation fails", async () => {
    mocks.escalate.mockRejectedValue(new Error("database unavailable"));
    const body = await (await create(request())).json();
    expect(body).toMatchObject({ ok: true, ticketId: id, status: "open" });
    expect(body.reply).toContain("could not answer or confirm a handover");
  });
  it("keeps an existing reply and escalates when the assistant fails", async () => {
    const body = await (await reply(request(), params)).json();
    expect(body).toMatchObject({ ok: true, status: "escalated" });
    expect(mocks.add).toHaveBeenCalledOnce();
    expect(mocks.escalate).toHaveBeenCalledWith(id);
  });
  it("rejects customer messages on a closed thread", async () => {
    mocks.get.mockResolvedValue({ id, status: "closed", channel: "chat" });
    const response = await reply(request(), params);
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ status: "closed" });
    expect(mocks.add).not.toHaveBeenCalled();
    expect(mocks.respond).not.toHaveBeenCalled();
  });
  it("keeps an already escalated conversation with a person", async () => {
    mocks.get.mockResolvedValue({ id, status: "escalated", channel: "chat" });
    const body = await (await reply(request(), params)).json();
    expect(body).toMatchObject({ ok: true, status: "escalated" });
    expect(mocks.respond).not.toHaveBeenCalled();
    expect(mocks.escalate).toHaveBeenCalledWith(id);
  });
  it("does not promise a saved message when storage fails", async () => {
    mocks.add.mockRejectedValue(new Error("database unavailable"));
    const result = await reply(request(), params);
    expect(result.status).toBe(500);
    expect(mocks.respond).not.toHaveBeenCalled();
  });
});
