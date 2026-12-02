"use client";

import React, { useEffect, useState } from "react";
import { api, Button, Chip, Empty, errorText, ErrorBox, Field, Input, Loading, PageHeader, Panel, Select, StatusChip, Textarea, useConfirm, useLoad, useToast } from "@/components/studio/ui";
import { PLATFORM_STATUSES, type StudioSettings } from "@/shared/studio/model";

interface Platform {
  id: string;
  key: string;
  name: string;
  status: string;
  handle: string | null;
  url: string | null;
}
interface Slot {
  id: string;
  time: string;
  weekdays: string;
  label: string | null;
  active: boolean;
}
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export default function SettingsPage() {
  const toast = useToast();
  const confirm = useConfirm();
  const st = useLoad<{ settings: StudioSettings }>("/api/studio/settings");
  const plats = useLoad<{ items: Platform[] }>("/api/studio/platforms");
  const slots = useLoad<{ items: Slot[] }>("/api/studio/slots");
  const [s, setS] = useState<StudioSettings | null>(null);
  const [cats, setCats] = useState("");
  const [saving, setSaving] = useState(false);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [np, setNp] = useState({ key: "", name: "" });
  const [ns, setNs] = useState("12:00");

  useEffect(() => {
    if (st.data) {
      setS(st.data.settings);
      setCats(st.data.settings.categories.join("\n"));
    }
  }, [st.data]);

  if (st.loading && !s) return <Loading />;
  if (st.error || !s) return <ErrorBox text={st.error ?? "No settings"} onRetry={st.reload} />;

  const save = async () => {
    setSaving(true);
    setErrs({});
    const body = { ...s, categories: cats.split("\n").map((c) => c.trim()).filter(Boolean) };
    const r = await api("/api/studio/settings", { method: "PUT", body });
    setSaving(false);
    if (!r.ok) {
      setErrs(Object.fromEntries((r.data.issues ?? []).map((i) => [i.path, i.message])));
      return toast("error", errorText(r));
    }
    toast("ok", "Settings saved");
    void st.reload();
  };

  const patchPlatform = async (p: Platform, body: Record<string, unknown>) => {
    const r = await api(`/api/studio/platforms/${p.id}`, { method: "PATCH", body });
    toast(r.ok ? "ok" : "error", r.ok ? "Platform saved" : errorText(r));
    void plats.reload();
  };
  const addPlatform = async () => {
    const r = await api("/api/studio/platforms", { body: { key: np.key.toLowerCase(), name: np.name, status: "planned", sortOrder: 10 } });
    toast(r.ok ? "ok" : "error", r.ok ? "Platform added (planned)" : errorText(r));
    if (r.ok) setNp({ key: "", name: "" });
    void plats.reload();
  };
  const delPlatform = async (p: Platform) => {
    if (!(await confirm.ask(`Delete ${p.name}?`))) return;
    const r = await api(`/api/studio/platforms/${p.id}`, { method: "DELETE" });
    toast(r.ok ? "ok" : "error", r.ok ? "Deleted" : errorText(r));
    void plats.reload();
  };
  const patchSlot = async (sl: Slot, body: Record<string, unknown>) => {
    const r = await api(`/api/studio/slots/${sl.id}`, { method: "PATCH", body });
    if (!r.ok) toast("error", errorText(r));
    void slots.reload();
  };
  const addSlot = async () => {
    const r = await api("/api/studio/slots", { body: { time: ns, weekdays: "1111111", active: true } });
    toast(r.ok ? "ok" : "error", r.ok ? "Slot added" : errorText(r));
    void slots.reload();
  };
  const delSlot = async (sl: Slot) => {
    const r = await api(`/api/studio/slots/${sl.id}`, { method: "DELETE" });
    toast(r.ok ? "ok" : "error", r.ok ? "Slot removed" : errorText(r));
    void slots.reload();
  };
  const sync = async () => {
    const r = await api<{ sync: { created: number; updated: number }; ideasImported: number }>("/api/studio/sync", { body: {} });
    toast(r.ok ? "ok" : "error", r.ok ? `Synced: ${r.data.sync.created} new film(s), ${r.data.sync.updated} updated, ${r.data.ideasImported} idea(s) imported` : errorText(r));
  };

  const color = (k: keyof StudioSettings["colors"], label: string) => (
    <Field label={label} error={errs[`colors.${k}`]}>
      <div className="flex gap-2">
        <input type="color" value={s.colors[k]} onChange={(e) => setS({ ...s, colors: { ...s.colors, [k]: e.target.value.toUpperCase() } })} aria-label={`${label} picker`} className="h-9 w-12 bg-transparent border-2 border-[var(--pe-line)] rounded" />
        <Input value={s.colors[k]} onChange={(e) => setS({ ...s, colors: { ...s.colors, [k]: e.target.value } })} />
      </div>
    </Field>
  );

  return (
    <>
      <PageHeader
        title="Studio settings"
        icon="settings"
        sub="Name, colors, schedule, platforms and preferences."
        actions={
          <Button onClick={save} disabled={saving}>
            {saving ? "Saving..." : "Save settings"}
          </Button>
        }
      />
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="Studio">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Studio name" error={errs.studioName}>
              <Input value={s.studioName} onChange={(e) => setS({ ...s, studioName: e.target.value })} />
            </Field>
            <Field label="Timezone" hint="A name like Asia/Manila" error={errs.timezone}>
              <Input value={s.timezone} onChange={(e) => setS({ ...s, timezone: e.target.value })} />
            </Field>
            <Field label="Weekly posting goal" error={errs.weeklyGoal}>
              <Input type="number" min={0} value={s.weeklyGoal} onChange={(e) => setS({ ...s, weeklyGoal: Number(e.target.value) })} />
            </Field>
          </div>
          <h3 className="font-mono text-xs uppercase tracking-wider text-[var(--pe-muted)] mt-4 mb-2">Brand colors</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            {color("orange", "Orange (actions)")}
            {color("blue", "Electric blue (information)")}
            {color("navy", "Dark navy (background)")}
            {color("slate", "Slate gray")}
            {color("white", "Warm white (text)")}
          </div>
          <p className="text-xs text-[var(--pe-slate)] mt-2">Colors apply to the studio pages after saving. The films keep their own series colors.</p>
        </Panel>

        <Panel title="Publishing slots" actions={<span className="text-xs text-[var(--pe-muted)]">{s.timezone}</span>}>
          {!slots.data?.items.length ? (
            <Empty icon="schedule" title="No slots" text="Add the times you post." />
          ) : (
            <ul className="space-y-2">
              {slots.data.items.map((sl) => (
                <li key={sl.id} className="flex flex-wrap items-center gap-2">
                  <Input type="time" aria-label="Slot time" className="w-28" defaultValue={sl.time} onBlur={(e) => e.target.value !== sl.time && patchSlot(sl, { time: e.target.value })} />
                  <div className="flex gap-0.5" role="group" aria-label="Days">
                    {DAYS.map((d, i) => (
                      <button key={d} type="button" aria-pressed={sl.weekdays[i] === "1"} onClick={() => patchSlot(sl, { weekdays: sl.weekdays.slice(0, i) + (sl.weekdays[i] === "1" ? "0" : "1") + sl.weekdays.slice(i + 1) })} className={`px-1.5 py-1 text-[10px] rounded border ${sl.weekdays[i] === "1" ? "bg-[var(--pe-orange)] border-[var(--pe-orange)] text-white" : "border-[var(--pe-line)] text-[var(--pe-muted)]"}`}>
                        {d}
                      </button>
                    ))}
                  </div>
                  <label className="flex items-center gap-1 text-xs">
                    <input type="checkbox" checked={sl.active} onChange={(e) => patchSlot(sl, { active: e.target.checked })} /> active
                  </label>
                  <Button size="sm" variant="danger" onClick={() => delSlot(sl)} aria-label={`Remove slot ${sl.time}`}>
                    Remove
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex gap-2 mt-3 items-end">
            <Field label="New slot">
              <Input type="time" value={ns} onChange={(e) => setNs(e.target.value)} className="w-28" />
            </Field>
            <Button variant="secondary" onClick={addSlot}>
              Add slot
            </Button>
          </div>
        </Panel>

        <Panel title="Platforms">
          <ul className="space-y-3">
            {(plats.data?.items ?? []).map((p) => (
              <li key={p.id} className="grid gap-2 sm:grid-cols-[1fr_8rem_auto] items-end border-b border-[var(--pe-line)] pb-3">
                <div className="min-w-0">
                  <div className="font-semibold flex items-center gap-2">
                    {p.name} <StatusChip status={p.status} />
                  </div>
                  <Input aria-label={`${p.name} handle`} defaultValue={p.handle ?? ""} placeholder="@handle or page name" onBlur={(e) => e.target.value !== (p.handle ?? "") && patchPlatform(p, { handle: e.target.value || null })} className="mt-1" />
                </div>
                <Field label="Status">
                  <Select value={p.status} onChange={(e) => patchPlatform(p, { status: e.target.value })} options={PLATFORM_STATUSES} />
                </Field>
                <Button size="sm" variant="danger" onClick={() => delPlatform(p)}>
                  Delete
                </Button>
              </li>
            ))}
          </ul>
          <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] items-end mt-3">
            <Field label="New platform key" hint="lowercase, e.g. threads">
              <Input value={np.key} onChange={(e) => setNp({ ...np, key: e.target.value })} />
            </Field>
            <Field label="Name">
              <Input value={np.name} onChange={(e) => setNp({ ...np, name: e.target.value })} />
            </Field>
            <Button variant="secondary" onClick={addPlatform} disabled={!np.key || !np.name}>
              Add (planned)
            </Button>
          </div>
          <p className="text-xs text-[var(--pe-slate)] mt-2">Planned platforms (like YouTube Shorts) get no draft posts until you switch them to active.</p>
        </Panel>

        <Panel title="Categories and preferences">
          <Field label="Idea categories" hint="One per line" error={errs.categories}>
            <Textarea rows={8} value={cats} onChange={(e) => setCats(e.target.value)} />
          </Field>
          <h3 className="font-mono text-xs uppercase tracking-wider text-[var(--pe-muted)] mt-4 mb-2">Alerts on the studio floor</h3>
          {(
            [
              ["gateWaiting", "A script or final cut is waiting for my approval"],
              ["runFinished", "A film run failed or needs a look"],
              ["publishDue", "A scheduled post is due within a day"],
            ] as const
          ).map(([k, label]) => (
            <label key={k} className="flex items-center gap-2 text-sm mb-1">
              <input type="checkbox" checked={s.notifications[k]} onChange={(e) => setS({ ...s, notifications: { ...s.notifications, [k]: e.target.checked } })} /> {label}
            </label>
          ))}
          <label className="flex items-center gap-2 text-sm mt-3">
            <input type="checkbox" checked={s.reduceMotion} onChange={(e) => setS({ ...s, reduceMotion: e.target.checked })} /> Reduce motion (stops the office animation)
          </label>
          <p className="text-xs text-[var(--pe-slate)] mt-2">Alerts appear on the Studio floor page; the studio sends no email or push messages.</p>
        </Panel>

        <Panel title="Auto sync" className="xl:col-span-2">
          <p className="text-sm text-[var(--pe-muted)] mb-2">
            While the studio is open, it brings in the film folders, their files and the content sheet's calendar by itself. The button in the sidebar still syncs on demand.
          </p>
          <Field label="Sync every">
            <Select
              value={String(s.autoSyncMinutes ?? 10)}
              onChange={(e) => setS({ ...s, autoSyncMinutes: Number(e.target.value) })}
              options={[
                { value: "0", label: "Off (only when I click)" },
                { value: "5", label: "5 minutes" },
                { value: "10", label: "10 minutes" },
                { value: "30", label: "30 minutes" },
                { value: "60", label: "1 hour" },
              ]}
            />
          </Field>
          <p className="text-xs text-[var(--pe-slate)] mt-2">Save the settings to apply it.</p>
        </Panel>

        <Panel title="Studio data" className="xl:col-span-2">
          <p className="text-sm text-[var(--pe-muted)] mb-2">
            Brings the film folders in as videos, imports the playbook backlog as ideas, and creates the default platforms and slots. Safe to repeat: nothing is overwritten.
          </p>
          <Button variant="secondary" icon="sync" onClick={sync}>
            Sync from film folders and playbook
          </Button>
          <div className="mt-3 flex gap-2 flex-wrap">
            <Chip>Database: SQL Server (Prisma)</Chip>
            <Chip>Posting: manual</Chip>
          </div>
        </Panel>
      </div>
      {confirm.node}
    </>
  );
}
