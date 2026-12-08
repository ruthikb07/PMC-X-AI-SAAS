import React, { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import { api, type Session } from "./api";
import { Btn, s } from "./field-ui";
import type {
  CompanyEnterpriseNotificationsView,
  CompanyNotification,
} from "../../packages/contracts/views";

export default function Notifications({
  session,
  companyId,
  onDenied,
}: {
  session: Session;
  companyId: string;
  onDenied: () => void;
}) {
  const [rows, setRows] = useState<CompanyNotification[]>([]);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const epoch = useRef(0);
  const active = useRef(true);

  async function load() {
    const id = ++epoch.current;
    const current = () => active.current && id === epoch.current;
    setBusy(true);
    setError("");
    try {
      const result = await api<CompanyEnterpriseNotificationsView>(
        `/v1/companies/${companyId}/enterprise`,
        session,
      );
      if (current()) setRows(result.data.notifications ?? []);
    } catch (e) {
      if (current()) {
        const status = (e as { status?: number }).status;
        setError((e as Error).message);
        if (status === 401 || status === 403 || status === 404) onDenied();
      }
    } finally {
      if (current()) setBusy(false);
    }
  }

  useEffect(() => {
    active.current = true;
    void load();
    return () => {
      active.current = false;
      ++epoch.current;
    };
  }, [companyId, session.token]);

  async function markRead(nid: string) {
    const id = ++epoch.current;
    const current = () => active.current && id === epoch.current;
    setBusy(true);
    setError("");
    try {
      await api(
        `/v1/companies/${companyId}/enterprise/notifications/${nid}/read`,
        session,
        {},
      );
      if (current()) {
        setRows((prev) =>
          prev.map((row) =>
            row.id === nid
              ? { ...row, is_read: true, read_at: new Date().toISOString() }
              : row,
          ),
        );
      }
    } catch (e) {
      if (current()) {
        const status = (e as { status?: number }).status;
        setError((e as Error).message);
        if (status === 401 || status === 403 || status === 404) onDenied();
      }
    } finally {
      if (current()) setBusy(false);
    }
  }

  const unreadCount = rows.filter((r) => !r.is_read).length;
  const visible = unreadOnly ? rows.filter((r) => !r.is_read) : rows;

  return (
    <>
      <Text style={s.sub}>Project and company notifications</Text>
      <Text style={s.label}>Unread notifications: {unreadCount}</Text>
      <Btn disabled={busy} onPress={() => void load()}>
        Refresh notifications
      </Btn>
      <Btn disabled={busy} onPress={() => setUnreadOnly((v) => !v)}>
        {unreadOnly ? "Show all notifications" : "Show unread only"}
      </Btn>
      {error ? <Text style={s.notice}>{error}</Text> : null}
      {busy && <Text style={s.text}>Loading notifications.</Text>}
      {!busy && visible.length === 0 && (
        <Text style={s.text}>No matching notifications.</Text>
      )}
      {visible.map((row) => (
        <View key={row.id} style={s.card}>
          <Text style={s.label}>
            {row.category} · {row.severity} · {row.is_read ? "Read" : "Unread"}
          </Text>
          <Text style={s.sub}>{row.title}</Text>
          <Text style={s.text}>{row.body}</Text>
          {!row.is_read && (
            <Btn disabled={busy} onPress={() => void markRead(row.id)}>
              Mark read
            </Btn>
          )}
        </View>
      ))}
    </>
  );
}
