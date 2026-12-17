import { useEffect, useRef, useState } from "react";
import { LockPasswordIcon } from "@hugeicons/core-free-icons";
import { AppDialog } from "@/components/blocks/app-dialog";
import { FillButton } from "./bits";

/** Asks for the sync passcode once per device. Closing it keeps working locally. */
export function Unlock({ open, onUnlock, onClose }: { open: boolean; onUnlock: (pass: string) => Promise<boolean>; onClose: () => void }) {
  const [pass, setPass] = useState("");
  const [state, setState] = useState<"idle" | "checking" | "wrong">("idle");
  const [shake, setShake] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (open) {
      setPass("");
      setState("idle");
    }
  }, [open]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pass.trim() || state === "checking") return;
    setState("checking");
    if (await onUnlock(pass)) onClose();
    else {
      setState("wrong");
      setShake((n) => n + 1);
      input.current?.select();
    }
  };

  return (
    <AppDialog
      open={open}
      onClose={onClose}
      onSubmit={submit}
      initialFocus={input}
      shake={shake}
      icon={LockPasswordIcon}
      title="Unlock sync"
      description="Enter the passcode once on this device. It stays remembered, and your ticks sync everywhere."
      footer={
        <>
          <FillButton type="button" onClick={onClose}>Not now</FillButton>
          <FillButton variant="solid" type="submit" disabled={state === "checking"}>{state === "checking" ? "Checking" : "Unlock"}</FillButton>
        </>
      }
    >
      <input
        ref={input}
        className="dlg-input"
        type="password"
        autoComplete="current-password"
        aria-label="Passcode"
        aria-invalid={state === "wrong"}
        aria-describedby="unlock-err"
        placeholder="Passcode"
        value={pass}
        onChange={(e) => {
          setPass(e.target.value);
          if (state === "wrong") setState("idle");
        }}
      />
      <p id="unlock-err" className="dlg-err" role="alert">{state === "wrong" ? "That passcode didn't work." : ""}</p>
    </AppDialog>
  );
}
