// Renders the views headlessly with OpenTUI's test renderer to catch layout
// and formatting mistakes. Colors are not checked (fake theme).
import { describe, expect, test } from "bun:test"
import type { ResolvedTheme } from "@opencode/theme/tui"
import { RGBA } from "@opentui/core"
import { testRender } from "@opentui/solid"
import { computeStats, type SessionStats } from "../src/stats.ts"
import { Footer, Sidebar } from "../src/ui.tsx"
import { collect, loadEvents } from "./helpers.ts"

const gray = RGBA.fromHex("#888888")
const theme = {
  text: { base: gray, muted: gray, faint: gray, feedback: { error: { base: gray } } },
} as unknown as ResolvedTheme

const MAIN = "ses_e441cef2effezkTEYTPDNwGO7P"
const records = collect(await loadEvents("run1.events.jsonl"))
const stats = computeStats(records, MAIN, 0)
const now = stats.startedAt + 125_000 // wall clock 2m 05s

async function frame(view: () => any, width: number, height: number) {
  const setup = await testRender(view, { width, height })
  await setup.renderOnce()
  const text = setup.captureCharFrame()
  setup.renderer.destroy()
  return text
    .split("\n")
    .map((l) => l.trimEnd())
    .join("\n")
    .trimEnd()
}

describe("views", () => {
  test("sidebar shows the label", async () => {
    const out = await frame(() => <Sidebar theme={theme} stats={() => stats} now={() => now} label={() => "sqli-run3"} />, 36, 60)
    expect(out).toMatch(/Label\s+sqli-run3/)
  })

  test("footer", async () => {
    const out = await frame(() => <Footer theme={theme} stats={() => stats} now={() => now} />, 80, 1)
    expect(out).toBe("2m 05s · dec 86.8 t/s · pre 991 t/s")
  })

  test("footer before the first request shows --", async () => {
    const empty: SessionStats = computeStats(records.filter((r) => r.type === "session"), MAIN, 0)
    const out = await frame(() => <Footer theme={theme} stats={() => empty} now={() => now} />, 80, 1)
    expect(out).toBe("2m 05s · dec -- · pre --")
  })

  test("footer renders nothing without stats", async () => {
    const out = await frame(() => <Footer theme={theme} stats={() => undefined} now={() => now} />, 80, 1)
    expect(out).toBe("")
  })

  test("sidebar", async () => {
    const out = await frame(() => <Sidebar theme={theme} stats={() => stats} now={() => now} />, 36, 60)
    expect(out).toContain("Session stats")
    expect(out).toMatch(/Wall clock\s+2m 05s/)
    expect(out).toMatch(/Active\s+47\.9s/)
    expect(out).toMatch(/Waiting for user\s+1m 17s/)
    expect(out).toMatch(/main\s+90\.6 t\/s/)
    expect(out).toMatch(/sub-agents\s+69\.3 t\/s/)
    expect(out).toMatch(/Cache hit\s+59%/)
    expect(out).toMatch(/  not streamed\s+2/)
    expect(out).toMatch(/Model requests\s+7\n/)
    expect(out).toMatch(/Tool calls\s+6\n/)
    expect(out).not.toContain("failed")
    expect(out).toContain("Of which sub-agents")
    expect(out).toMatch(/Input \/ output\s+17\.1k \/ 400/)
    expect(out).toMatch(/Output\s+3\.1k\nReasoning\s+in output\nCache read/) // fixture provider doesn't report reasoning
    for (const removed of ["Time split", "Avg TTFT", "Context", "Compactions", "per request"]) expect(out).not.toContain(removed)
  })

  test("sidebar shows reported reasoning tokens, and no row without reasoning", async () => {
    const reported = structuredClone(stats)
    reported.total.reasoningUnreported = false
    reported.total.tokens.reasoning = 6987
    expect(await frame(() => <Sidebar theme={theme} stats={() => reported} now={() => now} />, 36, 60)).toMatch(/Reasoning\s+7\.0k/)
    const none = structuredClone(reported)
    none.total.tokens.reasoning = 0
    expect(await frame(() => <Sidebar theme={theme} stats={() => none} now={() => now} />, 36, 60)).not.toContain("Reasoning")
  })

  test("sidebar shows failures in brackets instead of separate rows", async () => {
    const failing = structuredClone(stats)
    failing.total.failedRequests = 1
    failing.total.tools.failed = 1
    failing.total.tools.byName.shell!.failed = 1
    failing.subAgents.failedRequests = 1
    failing.subAgents.tools.failed = 1
    const out = await frame(() => <Sidebar theme={theme} stats={() => failing} now={() => now} />, 36, 60)
    expect(out).toMatch(/Model requests\s+7 \(1 failed\)/)
    expect(out).toMatch(/Tool calls\s+6 \(1 failed\)/)
    expect(out).toMatch(/  shell\s+2 \(1 failed\)/)
    expect(out).toMatch(/Requests\s+4 \(1 failed\)/)
    expect(out).toMatch(/Tool calls\s+2 \(1 failed\)/)
    expect(out).not.toMatch(/^\s+failed/m)
  })
})
