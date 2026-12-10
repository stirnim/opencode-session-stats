// Footer and sidebar views. They only read SessionStats; all numbers are
// computed elsewhere. Colors come from the TUI theme.
import type { ResolvedTheme } from "@opencode/theme/tui"
import type { RGBA } from "@opentui/core"
import { For, Show, type Accessor, type JSX } from "solid-js"
import { count, duration, MISSING, percent, rate } from "./format.ts"
import type { GroupStats, SessionStats } from "./stats.ts"

interface ViewProps {
  theme: ResolvedTheme
  stats: () => SessionStats | undefined
  now: () => number
}

const wallMs = (s: SessionStats, now: number) => Math.max(0, now - s.startedAt)

/** Value color: faint for missing, error color when `bad` is true. */
function valueColor(theme: ResolvedTheme, text: string, bad = false): RGBA {
  if (text === MISSING) return theme.text.faint
  return bad ? theme.text.feedback.error.base : theme.text.base
}

/** Compact one-liner for prompt.footer.status: wall clock, decode, prefill. */
export function Footer(props: ViewProps): JSX.Element {
  const t = props.theme
  const value = (text: () => string) => <span style={{ fg: valueColor(t, text()) }}>{text()}</span>
  const part = (label: string, text: () => string) => (
    <>
      <span style={{ fg: t.text.faint }}> · </span>
      <span style={{ fg: t.text.muted }}>{label} </span>
      {value(text)}
    </>
  )
  return (
    <Show when={props.stats()}>
      {(s: Accessor<SessionStats>) => (
        <text>
          {value(() => duration(wallMs(s(), props.now())))}
          {part("dec", () => withUnit(rate(s().total.decodeRate), " t/s"))}
          {part("pre", () => withUnit(rate(s().total.prefillRate), " t/s"))}
        </text>
      )}
    </Show>
  )
}

const withUnit = (value: string, unit: string) => (value === MISSING ? value : value + unit)
/** "74", or "74 (1 failed)" when some failed. */
const withFailed = (total: number, failed: number) => (failed > 0 ? `${total} (${failed} failed)` : String(total))
const toolSummary = (g: GroupStats) => withFailed(g.tools.calls, g.tools.failed)

interface RowData {
  label: string
  value: string
  bad?: boolean
  /** Indented detail row; its value is muted unless `bad`. */
  detail?: boolean
}

function Row(props: { theme: ResolvedTheme; row: RowData }): JSX.Element {
  const t = props.theme
  return (
    <box flexDirection="row" justifyContent="space-between" paddingLeft={props.row.detail ? 2 : 0}>
      <text fg={t.text.muted}>{props.row.label}</text>
      <text fg={props.row.detail && !props.row.bad && props.row.value !== MISSING ? t.text.muted : valueColor(t, props.row.value, props.row.bad)}>
        {props.row.value}
      </text>
    </box>
  )
}

function Section(props: { theme: ResolvedTheme; title: string; rows: () => RowData[] }): JSX.Element {
  return (
    <box flexDirection="column" paddingTop={1}>
      <text fg={props.theme.text.base}>
        <b>{props.title}</b>
      </text>
      <For each={props.rows()}>{(row) => <Row theme={props.theme} row={row} />}</For>
    </box>
  )
}

function timeRows(s: SessionStats, now: number): RowData[] {
  const wall = wallMs(s, now)
  return [
    { label: "Wall clock", value: duration(wall) },
    { label: "Active", value: duration(s.total.activeMs) },
    { label: "Waiting for user", value: duration(Math.max(0, wall - s.total.activeMs)) },
  ]
}

function rateRows(s: SessionStats): RowData[] {
  const g = s.total
  const rows: RowData[] = [{ label: "Decode", value: withUnit(rate(g.decodeRate), " t/s") }]
  if (s.subAgents.sessions > 0) {
    rows.push({ label: "main", value: withUnit(rate(s.main.decodeRate), " t/s"), detail: true })
    rows.push({ label: "sub-agents", value: withUnit(rate(s.subAgents.decodeRate), " t/s"), detail: true })
  }
  rows.push(
    { label: "Prefill", value: withUnit(rate(g.prefillRate), " t/s") },
    { label: "Cache hit", value: percent(g.cacheHitRate) },
  )
  return rows
}

function requestRows(g: GroupStats): RowData[] {
  const rows: RowData[] = [
    { label: "Model requests", value: withFailed(g.requests, g.failedRequests), bad: g.failedRequests > 0 },
  ]
  if (g.unstreamedRequests > 0) rows.push({ label: "not streamed", value: String(g.unstreamedRequests), detail: true })
  if (g.retries > 0) rows.push({ label: "retries", value: String(g.retries), detail: true })
  rows.push({ label: "Tool calls", value: toolSummary(g), bad: g.tools.failed > 0 })
  const byName = Object.entries(g.tools.byName).toSorted((a, b) => b[1].calls - a[1].calls)
  for (const [name, t] of byName) rows.push({ label: name, value: withFailed(t.calls, t.failed), bad: t.failed > 0, detail: true })
  return rows
}

function tokenRows(g: GroupStats): RowData[] {
  const rows: RowData[] = [
    { label: "Input", value: count(g.tokens.input) },
    { label: "Output", value: count(g.tokens.output) },
  ]
  // Output excludes reasoning unless the provider doesn't report it separately.
  if (g.reasoningUnreported) rows.push({ label: "Reasoning", value: "in output" })
  else if (g.tokens.reasoning > 0) rows.push({ label: "Reasoning", value: count(g.tokens.reasoning) })
  rows.push({ label: "Cache read", value: count(g.tokens.cacheRead) })
  return rows
}

function subAgentRows(g: GroupStats): RowData[] {
  return [
    { label: "Sessions", value: String(g.sessions) },
    { label: "Requests", value: withFailed(g.requests, g.failedRequests), bad: g.failedRequests > 0 },
    { label: "Input / output", value: `${count(g.tokens.input)} / ${count(g.tokens.output)}` },
    { label: "Tool calls", value: toolSummary(g), bad: g.tools.failed > 0 },
    { label: "Active", value: duration(g.activeMs) },
  ]
}

/** Statistics panel for sidebar.content. A subset of the recorded stats; the JSON summary has all of them. */
export function Sidebar(props: ViewProps & { label?: () => string | undefined }): JSX.Element {
  const t = props.theme
  return (
    <Show when={props.stats()}>
      {(s: Accessor<SessionStats>) => (
        <box flexDirection="column">
          <text fg={t.text.base}>
            <b>Session stats</b>
          </text>
          <Show when={props.label?.()}>
            {(label: Accessor<string>) => <Row theme={t} row={{ label: "Label", value: label() }} />}
          </Show>
          {/* Only this block depends on the clock, so the rest doesn't re-render every second. */}
          <For each={timeRows(s(), props.now())}>{(row) => <Row theme={t} row={row} />}</For>
          <Section theme={t} title="Rates" rows={() => rateRows(s())} />
          <Section theme={t} title="Activity" rows={() => requestRows(s().total)} />
          <Section theme={t} title="Tokens" rows={() => tokenRows(s().total)} />
          <Show when={s().subAgents.sessions > 0}>
            <Section theme={t} title="Of which sub-agents" rows={() => subAgentRows(s().subAgents)} />
          </Show>
        </box>
      )}
    </Show>
  )
}
