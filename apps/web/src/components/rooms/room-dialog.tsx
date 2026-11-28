"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, MonitorSmartphone, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";

import { FormError } from "@/components/auth/auth-card";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogFooter, DialogHeader } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { api, errorMessage } from "@/lib/api";
import { formatRoomCode } from "@/lib/room-code";
import { timeAgo } from "@/lib/utils";

import { deviceName } from "./device-name";

type RoomInfo = {
  code: string;
  question: string;
  locked: boolean;
  expiresAt: string;
};

type Device = {
  id: string;
  via: "code" | "phone";
  userAgent: string | null;
  createdAt: string;
  lastSeenAt: string;
};
type RoomData = { room: RoomInfo | null; devices: Device[] };

/** The owner's view of a lab's room: create it, see the code, change the secret, or close it. */
export function RoomButton({ labId }: { labId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant="secondary"
        className="max-sm:size-10 max-sm:px-0"
        aria-label="Open on another computer"
        onClick={() => setOpen(true)}
      >
        <MonitorSmartphone />
        <span className="hidden sm:inline">Open on another computer</span>
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg">
          {open ? <RoomPanel labId={labId} /> : null}
        </DialogContent>
      </Dialog>
    </>
  );
}

function RoomPanel({ labId }: { labId: string }) {
  const client = useQueryClient();
  const key = ["room", labId];
  const room = useQuery({
    queryKey: key,
    queryFn: () => api<RoomData>(`/api/labs/${labId}/room`),
  });
  const [editing, setEditing] = useState(false);

  if (room.isPending) {
    return (
      <div className="grid place-items-center py-10">
        <Spinner />
      </div>
    );
  }
  const info = room.data?.room ?? null;
  const refresh = (next: RoomInfo | null) => {
    client.setQueryData<RoomData>(key, (old) => ({ room: next, devices: old?.devices ?? [] }));
    void client.invalidateQueries({ queryKey: key });
  };

  return (
    <div className="grid gap-6">
      {!info || editing ? (
        <SecretForm
          labId={labId}
          existing={info}
          onSaved={(next) => {
            refresh(next);
            setEditing(false);
          }}
          onCancel={info ? () => setEditing(false) : undefined}
        />
      ) : (
        <RoomView labId={labId} room={info} onChange={() => setEditing(true)} onUpdate={refresh} />
      )}
      {editing ? null : <Devices labId={labId} devices={room.data?.devices ?? []} />}
    </div>
  );
}

/** Every computer using the lab, and the other way in: approving one from this phone. */
function Devices({ labId, devices }: { labId: string; devices: Device[] }) {
  const client = useQueryClient();
  const signOut = useMutation({
    mutationFn: (deviceId: string) =>
      api(`/api/labs/${labId}/room/devices/${deviceId}`, { method: "DELETE" }),
    onSuccess: () => void client.invalidateQueries({ queryKey: ["room", labId] }),
    onError: (error) => toast.error(errorMessage(error)),
  });
  return (
    <>
      <div>
        <p className="text-caption font-semibold text-ink">Computers using this lab</p>
        {devices.length ? (
          <ul className="mt-2 divide-y divide-line border-y border-line">
            {devices.map((d) => (
              <li key={d.id} className="flex items-center gap-3 py-2.5 text-small">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-ink">{deviceName(d.userAgent)}</span>
                  <span className="block text-caption text-ink-faint">
                    {d.via === "phone" ? "Approved from your phone" : "Joined with the room code"}{" "}
                    {timeAgo(d.createdAt)}
                  </span>
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  loading={signOut.isPending && signOut.variables === d.id}
                  onClick={() => signOut.mutate(d.id)}
                >
                  <X />
                  Sign out
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-small text-ink-muted">None right now.</p>
        )}
      </div>
      <p className="border-t border-line pt-4 text-small text-ink-muted">
        No room code needed if you have your phone: on the computer, choose Approve from my phone on
        the join page, then{" "}
        <Link
          href={`/approve?lab=${labId}`}
          className="font-semibold text-pen underline hover:text-pen-hover"
        >
          approve it here
        </Link>
        .
      </p>
    </>
  );
}

function SecretForm({
  labId,
  existing,
  onSaved,
  onCancel,
}: {
  labId: string;
  existing: RoomInfo | null;
  onSaved: (room: RoomInfo) => void;
  onCancel?: () => void;
}) {
  const [question, setQuestion] = useState(existing?.question ?? "");
  const [answer, setAnswer] = useState("");
  const [newCode, setNewCode] = useState(false);
  const save = useMutation({
    mutationFn: () =>
      api<RoomData & { room: RoomInfo }>(`/api/labs/${labId}/room`, {
        method: "PUT",
        body: { question, answer, newCode },
      }),
    onSuccess: (res) => onSaved(res.room),
  });
  return (
    <form
      className="grid gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}
    >
      <DialogHeader
        title={existing ? "Change the secret question" : "Open on another computer"}
        description={
          existing
            ? "Every computer that joined will be signed out. The code stays the same unless you ask for a new one."
            : "Get a room code for this lab, then open it on any computer, like a lab machine, without signing in. Only this lab opens there."
        }
      />
      <FormError message={save.error ? errorMessage(save.error) : null} />
      <Field
        label="Secret question"
        htmlFor="room-question"
        hint="Something only you know, like your first lab partner's name."
      >
        <Input
          id="room-question"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          maxLength={140}
          required
        />
      </Field>
      <Field
        label="Answer"
        htmlFor="room-answer"
        hint="Pick one others can't guess or look up. Capital letters and extra spaces don't matter."
      >
        <Input
          id="room-answer"
          value={answer}
          onChange={(e) => setAnswer(e.target.value)}
          autoComplete="off"
          spellCheck={false}
          maxLength={80}
          required
        />
      </Field>
      {existing ? (
        <label className="flex items-center gap-2.5 text-small text-ink">
          <Checkbox checked={newCode} onCheckedChange={(v) => setNewCode(v === true)} />
          Also make a new room code
        </label>
      ) : null}
      <DialogFooter>
        {onCancel ? (
          <Button type="button" variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
        ) : null}
        <Button type="submit" loading={save.isPending}>
          {existing ? "Save" : "Make a room code"}
        </Button>
      </DialogFooter>
    </form>
  );
}

function RoomView({
  labId,
  room,
  onChange,
  onUpdate,
}: {
  labId: string;
  room: RoomInfo;
  onChange: () => void;
  onUpdate: (room: RoomInfo | null) => void;
}) {
  const close = useMutation({
    mutationFn: () => api(`/api/labs/${labId}/room`, { method: "DELETE" }),
    onSuccess: () => {
      onUpdate(null);
      toast.success("Room closed. Every computer using this lab was signed out.");
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  const code = formatRoomCode(room.code);
  const origin = typeof window === "undefined" ? "" : window.location.host;
  return (
    <div className="grid gap-6">
      <DialogHeader
        title="Open on another computer"
        description={
          <>
            On the other computer, go to{" "}
            <span className="font-semibold text-ink">{origin}/join</span> and enter this code. It
            asks your secret question before opening the lab.
          </>
        }
      />
      <div className="flex items-center justify-between gap-3 border-y-2 border-ink py-4">
        <p className="font-mono text-heading font-semibold tracking-[0.12em] text-ink sm:text-page">
          {code}
        </p>
        <Button
          variant="secondary"
          size="icon"
          aria-label="Copy room code"
          onClick={async () => {
            await navigator.clipboard.writeText(code);
            toast.success("Room code copied");
          }}
        >
          <Copy />
        </Button>
      </div>
      {room.locked ? (
        <p className="border border-pink bg-pink-soft px-3 py-2.5 text-small text-ink">
          Locked after too many wrong answers. Change the secret question to unlock it.
        </p>
      ) : null}
      <dl className="grid gap-1 text-small">
        <div className="flex gap-2">
          <dt className="text-ink-muted">Question:</dt>
          <dd className="font-medium text-ink">{room.question}</dd>
        </div>
        <div className="flex gap-2">
          <dt className="text-ink-muted">Works until:</dt>
          <dd className="text-ink">
            {new Date(room.expiresAt).toLocaleDateString(undefined, {
              month: "long",
              day: "numeric",
            })}
          </dd>
        </div>
      </dl>
      <DialogFooter className="sm:justify-between">
        <Button
          variant="ghost"
          className="text-danger"
          loading={close.isPending}
          onClick={() => close.mutate()}
        >
          Close the room
        </Button>
        <Button variant="secondary" onClick={onChange}>
          Change question
        </Button>
      </DialogFooter>
    </div>
  );
}
