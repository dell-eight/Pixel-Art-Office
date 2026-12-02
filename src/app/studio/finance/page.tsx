"use client";

import React, { useState } from "react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api, Button, Chip, Dialog, Empty, errorText, ErrorBox, Field, fmtDate, fmtMoney, Input, Loading, PageHeader, Panel, Progress, Select, Stat, StatusChip, Textarea, useConfirm, useLoad, useToast } from "@/components/studio/ui";
import { EXPENSE_CATEGORIES, REVENUE_CATEGORIES, SPONSOR_STATUSES } from "@/shared/studio/model";

interface Summary {
  currency: string;
  hasData: boolean;
  totals: { revenue: number; expenses: number; profit: number };
  thisMonth: { key: string; revenue: number; expenses: number; aiSpend: number; aiSpendUsd: number; profit: number };
  monthly: { month: string; revenue: number; expenses: number; profit: number }[];
  byCategory: Record<string, number>;
  expenseByCategory: Record<string, number>;
  byPlatform: { key: string; name: string; status: string; revenue: number }[];
  otherCurrency: number;
  affiliate: { links: number; clicks: number; conversions: number };
  sponsorships: { open: number; pipelineValue: number; paid: number };
}
interface Entry {
  id: string;
  date: string;
  category: string;
  amount: number;
  currency: string;
  note: string | null;
  platform?: { name: string } | null;
  sponsorship?: { brand: string } | null;
}
interface Sponsor {
  id: string;
  brand: string;
  status: string;
  value: number | null;
  currency: string;
  deliverables: string | null;
  contact: string | null;
}
interface Affiliate {
  id: string;
  name: string;
  url: string;
  program: string | null;
  clicks: number;
  conversions: number;
}
interface Settings {
  monetization: Record<string, { label: string; current: number; target: number }[]>;
}

const today = () => new Date().toISOString().slice(0, 10);
const label = (s: string) => s.replace(/_/g, " ");

export default function FinancePage() {
  const toast = useToast();
  const confirm = useConfirm();
  const sum = useLoad<Summary>("/api/studio/summary/finance");
  const rev = useLoad<{ items: Entry[] }>("/api/studio/revenue?take=50");
  const exp = useLoad<{ items: Entry[] }>("/api/studio/expenses?take=50");
  const spons = useLoad<{ items: Sponsor[] }>("/api/studio/sponsorships");
  const aff = useLoad<{ items: Affiliate[] }>("/api/studio/affiliates");
  const plats = useLoad<{ items: { id: string; key: string; name: string; status: string }[] }>("/api/studio/platforms");
  const settings = useLoad<{ settings: Settings }>("/api/studio/settings");
  const [dlg, setDlg] = useState<null | "revenue" | "expense" | "sponsor" | "affiliate" | "monet">(null);
  const [f, setF] = useState<Record<string, string>>({});
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [monet, setMonet] = useState<Record<string, { label: string; current: number; target: number }[]> | null>(null);

  const reloadAll = () => {
    void sum.reload();
    void rev.reload();
    void exp.reload();
    void spons.reload();
    void aff.reload();
    void settings.reload();
  };
  const open = (k: NonNullable<typeof dlg>, init: Record<string, string> = {}) => {
    setErrs({});
    setF({ date: today(), category: k === "expense" ? "ai_tools" : "affiliate", currency: "PHP", status: "lead", ...init });
    setDlg(k);
  };
  const submit = async () => {
    setBusy(true);
    setErrs({});
    const url = { revenue: "/api/studio/revenue", expense: "/api/studio/expenses", sponsor: "/api/studio/sponsorships", affiliate: "/api/studio/affiliates" }[dlg as "revenue"];
    const body =
      dlg === "revenue"
        ? { date: f.date, category: f.category, amount: f.amount, currency: f.currency, note: f.note || null, platformId: f.platformId || null, sponsorshipId: f.sponsorshipId || null }
        : dlg === "expense"
          ? { date: f.date, category: f.category, amount: f.amount, currency: f.currency, note: f.note || null }
          : dlg === "sponsor"
            ? { brand: f.brand, status: f.status, value: f.value, currency: f.currency, deliverables: f.deliverables || null, contact: f.contact || null }
            : { name: f.name, url: f.url, program: f.program || null, clicks: f.clicks || 0, conversions: f.conversions || 0 };
    const r = await api(url, { method: f.id ? "PATCH" : "POST", body });
    setBusy(false);
    if (!r.ok) {
      setErrs(Object.fromEntries((r.data.issues ?? []).map((i) => [i.path, i.message])));
      return toast("error", errorText(r));
    }
    toast("ok", "Saved");
    setDlg(null);
    reloadAll();
  };
  const remove = async (resource: string, id: string, what: string) => {
    if (!(await confirm.ask(`Delete this ${what}?`))) return;
    const r = await api(`/api/studio/${resource}/${id}`, { method: "DELETE" });
    toast(r.ok ? "ok" : "error", r.ok ? "Deleted" : errorText(r));
    reloadAll();
  };
  const saveMonet = async () => {
    if (!monet) return;
    setBusy(true);
    const r = await api("/api/studio/settings", { method: "PUT", body: { monetization: monet } });
    setBusy(false);
    toast(r.ok ? "ok" : "error", r.ok ? "Saved" : errorText(r));
    if (r.ok) {
      setDlg(null);
      reloadAll();
    }
  };

  const s = sum.data;
  const money = (n: number) => fmtMoney(n, s?.currency);
  const monthly = (s?.monthly ?? []).slice(-12).map((m) => ({ label: m.month, Revenue: m.revenue, Expenses: m.expenses }));
  const inp = (k: string, lbl: string, type = "text", extra?: React.ReactNode) => (
    <Field label={lbl} error={errs[k]}>
      <Input type={type} value={f[k] ?? ""} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
      {extra}
    </Field>
  );

  return (
    <>
      <PageHeader
        title="Monetization and finance"
        icon="payments"
        sub="Money you record. Nothing is assumed: no earnings, no eligibility."
        actions={
          <>
            <Button icon="add" onClick={() => open("revenue")}>
              Add income
            </Button>
            <Button variant="secondary" icon="remove" onClick={() => open("expense")}>
              Add expense
            </Button>
          </>
        }
      />
      {sum.loading && !s ? (
        <Loading />
      ) : sum.error || !s ? (
        <ErrorBox text={sum.error ?? "No data"} onRetry={sum.reload} />
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-2">
            <Stat label={`Income ${s.thisMonth.key}`} value={money(s.thisMonth.revenue)} tone="green" />
            <Stat label="Expenses (entered)" value={money(s.thisMonth.expenses)} />
            <Stat label="AI spend (budget ledger)" value={money(s.thisMonth.aiSpend)} hint={`$${s.thisMonth.aiSpendUsd.toFixed(2)} estimated`} tone="blue" />
            <Stat label="Profit this month" value={money(s.thisMonth.profit)} tone={s.thisMonth.profit >= 0 ? "green" : "orange"} hint="income − expenses − AI spend" />
            <Stat label="All time income" value={money(s.totals.revenue)} hint={`expenses ${money(s.totals.expenses)}`} />
          </div>
          {s.otherCurrency > 0 && <p className="text-xs text-[var(--pe-amber)]">{s.otherCurrency} record(s) are in another currency and are not included in the {s.currency} totals (no exchange rates are assumed).</p>}

          <div className="grid gap-4 lg:grid-cols-2">
            <Panel title="Income and expenses by month">
              {monthly.length === 0 ? (
                <p className="text-sm text-[var(--pe-muted)] py-6 text-center">Record income or expenses to see months.</p>
              ) : (
                <div className="h-56" role="img" aria-label="Income and expenses by month">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={monthly} margin={{ top: 4, right: 8, left: -8, bottom: 0 }}>
                      <CartesianGrid stroke="#2a3850" strokeDasharray="3 3" />
                      <XAxis dataKey="label" tick={{ fill: "#94a3b8", fontSize: 11 }} />
                      <YAxis tick={{ fill: "#94a3b8", fontSize: 11 }} />
                      <Tooltip contentStyle={{ background: "#162033", border: "2px solid #2a3850", color: "#f8fafc" }} />
                      <Legend />
                      <Bar dataKey="Revenue" fill="#22c55e" />
                      <Bar dataKey="Expenses" fill="#FF5A1F" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Panel>
            <Panel title="Income by platform and source">
              {Object.keys(s.byCategory).length === 0 ? (
                <p className="text-sm text-[var(--pe-muted)] py-6 text-center">No income recorded.</p>
              ) : (
                <ul className="text-sm space-y-1.5">
                  {Object.entries(s.byCategory)
                    .sort((a, b) => b[1] - a[1])
                    .map(([k, v]) => (
                      <li key={k} className="flex justify-between gap-2">
                        <span className="capitalize">{label(k)}</span>
                        <span className="tabular-nums">{money(v)}</span>
                      </li>
                    ))}
                </ul>
              )}
            </Panel>
          </div>

          <Panel title="Monetization progress" actions={<Button size="sm" variant="secondary" onClick={() => (setMonet(structuredClone(settings.data?.settings.monetization ?? {})), setDlg("monet"))}>Edit requirements</Button>}>
            <p className="text-xs text-[var(--pe-muted)] mb-3">Copy each platform&apos;s requirements from its own monetization page and enter where you stand. The studio does not know or assume what makes you eligible.</p>
            <div className="grid gap-4 md:grid-cols-2">
              {(plats.data?.items ?? []).map((p) => {
                const reqs = settings.data?.settings.monetization[p.key] ?? [];
                return (
                  <div key={p.id} className="min-w-0">
                    <div className="flex items-center gap-2 font-semibold mb-1">
                      {p.name} <StatusChip status={p.status} />
                      {p.status === "planned" && <span className="text-xs font-normal text-[var(--pe-muted)]">not launched</span>}
                    </div>
                    {reqs.length === 0 ? (
                      <p className="text-xs text-[var(--pe-slate)]">No requirements entered.</p>
                    ) : (
                      <ul className="space-y-1.5">
                        {reqs.map((r, i) => (
                          <li key={i}>
                            <div className="flex justify-between text-xs">
                              <span>{r.label}</span>
                              <span className="tabular-nums text-[var(--pe-muted)]">
                                {r.current.toLocaleString()} / {r.target.toLocaleString()}
                              </span>
                            </div>
                            <Progress value={r.target > 0 ? r.current / r.target : 0} tone={r.target > 0 && r.current >= r.target ? "green" : "blue"} />
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })}
            </div>
          </Panel>

          <div className="grid gap-4 xl:grid-cols-2">
            <Panel title="Income records">
              {!rev.data?.items.length ? (
                <Empty icon="payments" title="No income recorded" action={<Button size="sm" onClick={() => open("revenue")}>Add income</Button>} />
              ) : (
                <table className="w-full text-sm" data-testid="revenue-table">
                  <tbody>
                    {rev.data.items.map((r) => (
                      <tr key={r.id} className="border-b border-[var(--pe-line)]">
                        <td className="p-1.5 text-xs text-[var(--pe-muted)] whitespace-nowrap">{fmtDate(r.date, "UTC")}</td>
                        <td className="p-1.5 capitalize">
                          {label(r.category)}
                          {r.platform ? ` · ${r.platform.name}` : ""}
                          {r.sponsorship ? ` · ${r.sponsorship.brand}` : ""}
                          {r.note && <div className="text-xs text-[var(--pe-muted)] normal-case">{r.note}</div>}
                        </td>
                        <td className="p-1.5 text-right tabular-nums whitespace-nowrap">{fmtMoney(r.amount, r.currency)}</td>
                        <td className="p-1.5 text-right">
                          <Button size="sm" variant="danger" onClick={() => remove("revenue", r.id, "income record")} aria-label="Delete income record">
                            Delete
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Panel>
            <Panel title="Expense records">
              {!exp.data?.items.length ? (
                <Empty icon="receipt_long" title="No expenses recorded" text="AI spend is read from the budget ledger and is not entered here." action={<Button size="sm" onClick={() => open("expense")}>Add expense</Button>} />
              ) : (
                <table className="w-full text-sm">
                  <tbody>
                    {exp.data.items.map((r) => (
                      <tr key={r.id} className="border-b border-[var(--pe-line)]">
                        <td className="p-1.5 text-xs text-[var(--pe-muted)] whitespace-nowrap">{fmtDate(r.date, "UTC")}</td>
                        <td className="p-1.5 capitalize">
                          {label(r.category)}
                          {r.note && <div className="text-xs text-[var(--pe-muted)] normal-case">{r.note}</div>}
                        </td>
                        <td className="p-1.5 text-right tabular-nums whitespace-nowrap">{fmtMoney(r.amount, r.currency)}</td>
                        <td className="p-1.5 text-right">
                          <Button size="sm" variant="danger" onClick={() => remove("expenses", r.id, "expense")} aria-label="Delete expense">
                            Delete
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Panel>

            <Panel title="Sponsorships and partnerships" actions={<Button size="sm" variant="secondary" onClick={() => open("sponsor")}>Add deal</Button>}>
              {!spons.data?.items.length ? (
                <p className="text-sm text-[var(--pe-muted)]">No deals yet.</p>
              ) : (
                <ul className="divide-y divide-[var(--pe-line)]">
                  {spons.data.items.map((d) => (
                    <li key={d.id} className="py-2 text-sm">
                      <div className="flex items-center justify-between gap-2">
                        <strong>{d.brand}</strong>
                        <span className="flex items-center gap-2">
                          {d.value !== null && <span className="tabular-nums text-[var(--pe-muted)]">{fmtMoney(d.value, d.currency)}</span>}
                          <StatusChip status={d.status} />
                        </span>
                      </div>
                      {d.deliverables && <div className="text-xs text-[var(--pe-muted)]">{d.deliverables}</div>}
                      <div className="flex gap-1 mt-1">
                        <Button size="sm" variant="ghost" onClick={() => open("sponsor", { id: d.id, brand: d.brand, status: d.status, value: d.value === null ? "" : String(d.value), currency: d.currency, deliverables: d.deliverables ?? "", contact: d.contact ?? "" })}>
                          Edit
                        </Button>
                        <Button size="sm" variant="danger" onClick={() => remove("sponsorships", d.id, "deal")}>
                          Delete
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              <p className="text-xs text-[var(--pe-slate)] mt-2">
                {s.sponsorships.open} open · pipeline {money(s.sponsorships.pipelineValue)} · {s.sponsorships.paid} paid
              </p>
            </Panel>

            <Panel title="Affiliate links" actions={<Button size="sm" variant="secondary" onClick={() => open("affiliate")}>Add link</Button>}>
              {!aff.data?.items.length ? (
                <p className="text-sm text-[var(--pe-muted)]">No affiliate links yet. Clicks and conversions are numbers you copy from the program&apos;s dashboard.</p>
              ) : (
                <ul className="divide-y divide-[var(--pe-line)]">
                  {aff.data.items.map((a) => (
                    <li key={a.id} className="py-2 text-sm">
                      <div className="flex justify-between gap-2">
                        <strong className="truncate">{a.name}</strong>
                        <span className="text-[var(--pe-muted)] whitespace-nowrap">
                          {a.clicks} clicks · {a.conversions} conversions
                        </span>
                      </div>
                      <a href={a.url} target="_blank" rel="noreferrer" className="text-xs text-[var(--pe-blue)] hover:underline break-all">
                        {a.url}
                      </a>
                      <div className="flex gap-1 mt-1">
                        <Button size="sm" variant="ghost" onClick={() => open("affiliate", { id: a.id, name: a.name, url: a.url, program: a.program ?? "", clicks: String(a.clicks), conversions: String(a.conversions) })}>
                          Edit
                        </Button>
                        <Button size="sm" variant="danger" onClick={() => remove("affiliates", a.id, "affiliate link")}>
                          Delete
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              <p className="text-xs text-[var(--pe-slate)] mt-2">
                Total: {s.affiliate.clicks} clicks, {s.affiliate.conversions} conversions{s.affiliate.clicks > 0 ? ` (${((s.affiliate.conversions / s.affiliate.clicks) * 100).toFixed(1)}%)` : ""}
              </p>
            </Panel>
          </div>
        </div>
      )}

      <Dialog
        open={dlg === "revenue" || dlg === "expense"}
        onClose={() => setDlg(null)}
        title={dlg === "revenue" ? "Add income" : "Add expense"}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDlg(null)}>
              Cancel
            </Button>
            <Button onClick={submit} disabled={busy}>
              Save
            </Button>
          </>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          {inp("date", "Date", "date")}
          <Field label="Category" error={errs.category}>
            <Select value={f.category ?? ""} onChange={(e) => setF({ ...f, category: e.target.value })} options={dlg === "revenue" ? REVENUE_CATEGORIES : EXPENSE_CATEGORIES} />
          </Field>
          {inp("amount", "Amount", "number")}
          {inp("currency", "Currency (3 letters)")}
          {dlg === "revenue" && (
            <>
              <Field label="Platform (optional)">
                <Select value={f.platformId ?? ""} onChange={(e) => setF({ ...f, platformId: e.target.value })} options={[{ value: "", label: "None" }, ...(plats.data?.items ?? []).map((p) => ({ value: p.id, label: p.name }))]} />
              </Field>
              <Field label="Deal (optional)">
                <Select value={f.sponsorshipId ?? ""} onChange={(e) => setF({ ...f, sponsorshipId: e.target.value })} options={[{ value: "", label: "None" }, ...(spons.data?.items ?? []).map((p) => ({ value: p.id, label: p.brand }))]} />
              </Field>
            </>
          )}
          <div className="sm:col-span-2">{inp("note", "Note")}</div>
        </div>
      </Dialog>

      <Dialog
        open={dlg === "sponsor"}
        onClose={() => setDlg(null)}
        title={f.id ? "Edit deal" : "Add deal"}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDlg(null)}>
              Cancel
            </Button>
            <Button onClick={submit} disabled={busy}>
              Save
            </Button>
          </>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          {inp("brand", "Brand")}
          <Field label="Status">
            <Select value={f.status ?? "lead"} onChange={(e) => setF({ ...f, status: e.target.value })} options={SPONSOR_STATUSES} />
          </Field>
          {inp("value", "Value", "number")}
          {inp("currency", "Currency")}
          <div className="sm:col-span-2">
            <Field label="Deliverables">
              <Textarea rows={2} value={f.deliverables ?? ""} onChange={(e) => setF({ ...f, deliverables: e.target.value })} />
            </Field>
          </div>
          <div className="sm:col-span-2">{inp("contact", "Contact")}</div>
        </div>
      </Dialog>

      <Dialog
        open={dlg === "affiliate"}
        onClose={() => setDlg(null)}
        title={f.id ? "Edit affiliate link" : "Add affiliate link"}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDlg(null)}>
              Cancel
            </Button>
            <Button onClick={submit} disabled={busy}>
              Save
            </Button>
          </>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          {inp("name", "Name")}
          {inp("program", "Program")}
          <div className="sm:col-span-2">{inp("url", "Link")}</div>
          {inp("clicks", "Clicks", "number")}
          {inp("conversions", "Conversions", "number")}
        </div>
      </Dialog>

      <Dialog
        open={dlg === "monet"}
        onClose={() => setDlg(null)}
        title="Monetization requirements"
        wide
        footer={
          <>
            <Button variant="ghost" onClick={() => setDlg(null)}>
              Cancel
            </Button>
            <Button onClick={saveMonet} disabled={busy}>
              Save
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {(plats.data?.items ?? []).map((p) => (
            <fieldset key={p.id} className="border-2 border-[var(--pe-line)] rounded p-2">
              <legend className="px-1 text-sm font-semibold">{p.name}</legend>
              {(monet?.[p.key] ?? []).map((r, i) => (
                <div key={i} className="grid grid-cols-[1fr_5rem_5rem_auto] gap-2 mb-1.5 items-center">
                  <Input aria-label="Requirement" value={r.label} onChange={(e) => setMonet({ ...monet!, [p.key]: monet![p.key].map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })} />
                  <Input aria-label="Where you are" type="number" value={r.current} onChange={(e) => setMonet({ ...monet!, [p.key]: monet![p.key].map((x, j) => (j === i ? { ...x, current: Number(e.target.value) } : x)) })} />
                  <Input aria-label="Target" type="number" value={r.target} onChange={(e) => setMonet({ ...monet!, [p.key]: monet![p.key].map((x, j) => (j === i ? { ...x, target: Number(e.target.value) } : x)) })} />
                  <Button size="sm" variant="danger" onClick={() => setMonet({ ...monet!, [p.key]: monet![p.key].filter((_, j) => j !== i) })} aria-label="Remove requirement">
                    ×
                  </Button>
                </div>
              ))}
              <Button size="sm" variant="secondary" onClick={() => setMonet({ ...(monet ?? {}), [p.key]: [...(monet?.[p.key] ?? []), { label: "", current: 0, target: 0 }] })}>
                Add requirement
              </Button>
            </fieldset>
          ))}
          <p className="text-xs text-[var(--pe-muted)]">Columns: requirement, where you are now, the platform&apos;s target.</p>
        </div>
      </Dialog>
      {confirm.node}
    </>
  );
}
