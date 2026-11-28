"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ExternalLink, KeyRound, ShieldCheck, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { api, errorMessage, keys } from "@/lib/api";
import { authClient } from "@/lib/auth-client";
import { formatRoomCode } from "@/lib/room-code";
import { cn, timeAgo } from "@/lib/utils";

type KeyInfo = {
  provider: string;
  hint: string;
  validatedAt: string | null;
  updatedAt: string;
} | null;
type ProviderOption = { id: "anthropic" | "openai" | "google"; name: string; available: boolean };

export function SettingsView({
  user,
  initialKey,
  providers,
}: {
  user: { name: string; email: string };
  initialKey: KeyInfo;
  providers: ProviderOption[];
}) {
  return (
    <div className="mx-auto max-w-2xl px-4 pb-24 pt-6 sm:px-8 sm:pt-8">
      <h1 className="font-display text-page leading-none">Settings</h1>
      <ApiKeySection initialKey={initialKey} providers={providers} />
      <RoomsSection />
      <AccountSection user={user} />
    </div>
  );
}

function Section({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="mt-10">
      <h2 className="font-display text-title-lg leading-tight">{title}</h2>
      {description ? (
        <p className="mt-1 text-small leading-relaxed text-ink-muted">{description}</p>
      ) : null}
      <div className="mt-4 border-t-2 border-ink pt-5">{children}</div>
    </section>
  );
}

function ApiKeySection({
  initialKey,
  providers,
}: {
  initialKey: KeyInfo;
  providers: ProviderOption[];
}) {
  const qc = useQueryClient();
  const [key, setKey] = useState<KeyInfo>(initialKey);
  const [provider, setProvider] = useState<ProviderOption["id"]>("anthropic");
  const [secret, setSecret] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState(initialKey === null);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const result = await api<{ key: KeyInfo }>("/api/settings/api-key", {
        method: "PUT",
        body: { provider, apiKey: secret },
      });
      setKey(result.key);
      setSecret("");
      setEditing(false);
      void qc.invalidateQueries({ queryKey: keys.allowance });
      toast.success("Key checked and saved");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    try {
      await api("/api/settings/api-key", { method: "DELETE" });
      setKey(null);
      setEditing(true);
      void qc.invalidateQueries({ queryKey: keys.allowance });
      toast.success("Key removed");
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  return (
    <Section
      title="Your API key"
      description="Every month you get 3 free labs. After that, add a key from an AI provider and keep going without limits. Your provider bills you directly, usually under a dollar per lab."
    >
      {key && !editing ? (
        <div className="flex flex-wrap items-center gap-3">
          <span className="grid size-10 place-items-center rounded-sm bg-pen-soft text-pen">
            <CheckCircle2 className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-mono text-small">{key.hint}</p>
            <p className="text-caption text-ink-faint">
              {providers.find((p) => p.id === key.provider)?.name ?? key.provider} · checked{" "}
              {key.validatedAt ? timeAgo(key.validatedAt) : "never"}
            </p>
          </div>
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>
              Replace
            </Button>
            <Button variant="ghost" size="sm" onClick={() => void remove()}>
              <Trash2 />
              Remove
            </Button>
          </div>
        </div>
      ) : (
        <form
          className="grid gap-5"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <div role="radiogroup" aria-label="Provider" className="grid gap-2 sm:grid-cols-3">
            {providers.map((p) => (
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={provider === p.id}
                disabled={!p.available}
                onClick={() => setProvider(p.id)}
                className={cn(
                  "rounded-sm border px-3 py-2.5 text-left text-small transition-colors disabled:cursor-not-allowed disabled:opacity-50",
                  provider === p.id
                    ? "border-ink bg-surface-sunken text-ink"
                    : "border-line hover:border-line-strong",
                )}
              >
                <span className="block font-medium">{p.name}</span>
                <span className="block text-caption text-ink-faint">
                  {p.available ? "Supported" : "Coming soon"}
                </span>
              </button>
            ))}
          </div>
          <Field
            label="API key"
            htmlFor="api-key"
            error={error}
            hint={
              <a
                href="https://console.anthropic.com/settings/keys"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-pen underline hover:text-pen-hover"
              >
                Create a key in the Anthropic Console <ExternalLink className="size-3" />
              </a>
            }
          >
            <Input
              id="api-key"
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
              placeholder="sk-ant-..."
              autoComplete="off"
              spellCheck={false}
              className="font-mono"
              aria-invalid={Boolean(error)}
            />
          </Field>
          <p className="flex gap-2 rounded-sm bg-surface-sunken px-3 py-2.5 text-caption leading-relaxed text-ink-muted">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-pen" />
            Your key is encrypted before it's stored, and only the processing service can decrypt
            it. It's never shown again, logged, or used for anything but your labs.
          </p>
          <div className="flex justify-end gap-2">
            {key ? (
              <Button type="button" variant="secondary" onClick={() => setEditing(false)}>
                Cancel
              </Button>
            ) : null}
            <Button type="submit" loading={saving} disabled={!secret.trim()}>
              <KeyRound />
              Check and save
            </Button>
          </div>
        </form>
      )}
    </Section>
  );
}

type RoomRow = {
  labId: string;
  labName: string;
  code: string;
  locked: boolean;
  expiresAt: string;
  devices: number;
};

/** Every open room code, so a student can close one they forgot about. */
function RoomsSection() {
  const client = useQueryClient();
  const rooms = useQuery({
    queryKey: ["rooms"],
    queryFn: () => api<{ rooms: RoomRow[] }>("/api/me/rooms"),
  });
  const close = useMutation({
    mutationFn: (labId: string) => api(`/api/labs/${labId}/room`, { method: "DELETE" }),
    onSuccess: () => {
      toast.success("Room closed");
      void client.invalidateQueries({ queryKey: ["rooms"] });
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  const list = rooms.data?.rooms ?? [];
  return (
    <Section
      title="Room codes"
      description="Labs you can open on another computer with a room code and your secret question. Close a room to sign out every computer using it."
    >
      {rooms.isPending ? (
        <p className="text-small text-ink-muted">Loading…</p>
      ) : list.length ? (
        <ul className="divide-y divide-line">
          {list.map((room) => (
            <li key={room.labId} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3">
              <span className="min-w-0 flex-1">
                <Link
                  href={`/labs/${room.labId}`}
                  className="block truncate text-body font-semibold text-ink hover:underline"
                >
                  {room.labName}
                </Link>
                <span className="block text-caption text-ink-muted">
                  <span className="font-mono tracking-wider">{formatRoomCode(room.code)}</span>
                  {" · "}
                  {room.locked
                    ? "Locked after wrong answers"
                    : room.devices === 1
                      ? "1 computer using it"
                      : `${room.devices} computers using it`}
                </span>
              </span>
              <Button
                size="sm"
                variant="secondary"
                loading={close.isPending && close.variables === room.labId}
                onClick={() => close.mutate(room.labId)}
              >
                Close
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-small text-ink-muted">
          No open rooms. Open a lab and choose Open on another computer to make one.
        </p>
      )}
    </Section>
  );
}

function AccountSection({ user }: { user: { name: string; email: string } }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  return (
    <Section title="Account">
      <dl className="grid gap-3 text-small sm:grid-cols-[120px_1fr]">
        <dt className="text-ink-muted">Name</dt>
        <dd>{user.name}</dd>
        <dt className="text-ink-muted">Email</dt>
        <dd>{user.email}</dd>
      </dl>
      <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-line pt-5">
        <p className="min-w-0 flex-1 text-caption text-ink-muted">
          Deleting your account removes every lab, answer, and file. This can't be undone.
        </p>
        <Button variant="secondary" size="sm" className="text-danger" onClick={() => setOpen(true)}>
          Delete account
        </Button>
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader
            title="Delete your account?"
            description="All your labs, answers, uploaded manuals, and downloads are permanently deleted."
          />
          <DialogFooter>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={deleting}
              onClick={async () => {
                setDeleting(true);
                const { error } = await authClient.deleteUser();
                if (error) {
                  setDeleting(false);
                  toast.error(error.message ?? "Couldn't delete your account. Try again.");
                  return;
                }
                router.replace("/");
                router.refresh();
              }}
            >
              Delete everything
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Section>
  );
}
