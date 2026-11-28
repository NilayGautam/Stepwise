"use client";

import { ArrowLeft, ArrowRight } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { FormError } from "@/components/auth/auth-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { api, errorMessage } from "@/lib/api";
import { formatRoomCode, normalizeRoomCode, ROOM_CODE_LENGTH } from "@/lib/room-code";

import { PhoneJoin, PhoneJoinButton } from "./phone-join";

/** Joining a room: the code first, then the owner's secret question. */
export function JoinForm({ expired }: { expired: boolean }) {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [question, setQuestion] = useState<string | null>(null);
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState<string | null>(
    expired ? "Your time on this computer ended. Enter the room code again to keep going." : null,
  );
  const [loading, setLoading] = useState(false);
  const [phone, setPhone] = useState(false);
  const normalized = normalizeRoomCode(code);

  if (phone) return <PhoneJoin onBack={() => setPhone(false)} />;

  if (question === null) {
    return (
      <form
        className="grid gap-5"
        onSubmit={async (event) => {
          event.preventDefault();
          setLoading(true);
          setError(null);
          try {
            const res = await api<{ question: string }>("/api/rooms/question", {
              body: { code: normalized },
            });
            setQuestion(res.question);
          } catch (failure) {
            setError(errorMessage(failure));
          } finally {
            setLoading(false);
          }
        }}
      >
        <FormError message={error} />
        <Field
          label="Room code"
          htmlFor="code"
          hint="8 letters and numbers. Find it on the lab, under Open on another computer."
        >
          <Input
            id="code"
            name="code"
            value={code.length >= ROOM_CODE_LENGTH ? formatRoomCode(normalized) : code}
            onChange={(e) => setCode(e.target.value)}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            placeholder="K7QM-X4P9"
            className="h-16 font-mono text-heading uppercase tracking-[0.12em]"
            maxLength={12}
            required
            autoFocus
          />
        </Field>
        <Button
          type="submit"
          size="lg"
          className="w-full"
          loading={loading}
          disabled={normalized.length !== ROOM_CODE_LENGTH}
        >
          Continue
          <ArrowRight />
        </Button>
        <div className="flex items-center gap-3 text-caption text-ink-faint" aria-hidden="true">
          <span className="h-px flex-1 bg-line" />
          or
          <span className="h-px flex-1 bg-line" />
        </div>
        <PhoneJoinButton onClick={() => setPhone(true)} />
      </form>
    );
  }

  return (
    <form
      className="grid gap-5"
      onSubmit={async (event) => {
        event.preventDefault();
        setLoading(true);
        setError(null);
        try {
          const { labId } = await api<{ labId: string }>("/api/rooms/join", {
            body: { code: normalized, answer },
          });
          router.replace(`/labs/${labId}`);
          router.refresh();
        } catch (failure) {
          setError(errorMessage(failure));
          setLoading(false);
        }
      }}
    >
      <p className="font-mono text-body tracking-[0.12em] text-ink-muted">
        {formatRoomCode(normalized)}
      </p>
      <FormError message={error} />
      <Field label={<span className="text-lead leading-snug">{question}</span>} htmlFor="answer">
        <Input
          id="answer"
          name="answer"
          value={answer}
          onChange={(e) => setAnswer(e.target.value)}
          autoComplete="off"
          spellCheck={false}
          className="h-12 text-lead"
          required
          autoFocus
        />
      </Field>
      <Button
        type="submit"
        size="lg"
        className="w-full"
        loading={loading}
        disabled={!answer.trim()}
      >
        Open the lab
      </Button>
      <Button
        type="button"
        variant="ghost"
        onClick={() => {
          setQuestion(null);
          setAnswer("");
          setError(null);
        }}
      >
        <ArrowLeft />
        Use a different code
      </Button>
    </form>
  );
}
