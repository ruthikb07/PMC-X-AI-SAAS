import React, { useState, useRef } from "react";
import { Text, View } from "react-native";
import { Btn, Input, s } from "./field-ui";
import { origin } from "./api";
import { deleteOwnAccount } from "../../packages/contracts/delete-account";
export default function DeleteAccount({
  email,
  owner,
  onCancel,
  onDeleted,
}: {
  email: string;
  owner: string;
  onCancel: () => void;
  onDeleted: () => Promise<void>;
}) {
  const [password, setPassword] = useState(""),
    [factor, setFactor] = useState(""),
    [confirm, setConfirm] = useState(""),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false);
  const active = useRef(false);
  async function remove() {
    if (active.current || confirm.trim().toLowerCase() !== email.toLowerCase())
      return;
    active.current = true;
    setBusy(true);
    let deleted = false;
    try {
      await deleteOwnAccount({
        origin,
        nativeOrigin: process.env.EXPO_PUBLIC_WEB_ORIGIN ?? origin,
        email,
        password,
        factor,
        expectedOwner: owner,
      });
      deleted = true;
      await onDeleted();
    } catch (e) {
      setMessage(
        deleted
          ? "Account deleted. Reopen the app to retry device cleanup."
          : (e as Error).message,
      );
    } finally {
      active.current = false;
      setBusy(false);
      setPassword("");
      setFactor("");
    }
  }
  return (
    <View>
      <Text style={s.sub}>Permanently delete your account</Text>
      <Text style={s.text}>
        This removes sign-in credentials, recovery data and unsent work on this
        device. Issued project and financial records remain in the company audit
        history. Company owners must transfer ownership or close their companies
        first.
      </Text>
      <Input
        label={"Confirm your account email: " + email}
        value={confirm}
        change={setConfirm}
      />
      <Input
        label="Current password"
        value={password}
        change={setPassword}
        secret
      />
      <Input
        label="Authenticator or backup code (if enrolled)"
        value={factor}
        change={setFactor}
        secret
      />
      {!!message && (
        <Text accessibilityLiveRegion="polite" style={s.notice}>
          {message}
        </Text>
      )}
      <Btn
        disabled={
          busy ||
          !password ||
          confirm.trim().toLowerCase() !== email.toLowerCase()
        }
        onPress={() => void remove()}
      >
        Permanently delete my account
      </Btn>
      <Btn disabled={busy} onPress={onCancel}>
        Cancel deletion
      </Btn>
    </View>
  );
}
