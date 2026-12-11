import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo";
import * as SecureStore from "expo-secure-store";
import { authenticationFailure, type Session } from "./api";
import { sendQueuedRow } from "./queued-delivery";
import { delivered, markQueuedConflict, nextQueued } from "./store";

const taskName = "construction-os.field-outbox";
// Older installed development APKs can still use foreground delivery.
const supported =
  Platform.OS === "android" &&
  !!requireOptionalNativeModule("ExpoBackgroundTask") &&
  !!requireOptionalNativeModule("ExpoTaskManager");
const scheduler: typeof import("expo-background-task") | null = supported
  ? require("expo-background-task")
  : null;
const tasks: typeof import("expo-task-manager") | null = supported
  ? require("expo-task-manager")
  : null;

async function activeSession(): Promise<Session | null> {
  if (await SecureStore.getItemAsync("field-pending-cleanup")) return null;
  const raw = await SecureStore.getItemAsync("field-session");
  const session: Session | null = raw ? JSON.parse(raw) : null;
  return session?.owner &&
    session.token &&
    session.until > Date.now() &&
    (await SecureStore.getItemAsync("field-paused-token")) !== session.token
    ? session
    : null;
}

if (tasks && scheduler) {
  const { Success, Failed } = scheduler.BackgroundTaskResult;
  tasks.defineTask(taskName, async () => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 90_000);
    try {
      const session = await activeSession();
      if (!session) return Success;
      let project = "",
        task = "";
      while (!controller.signal.aborted) {
        const row = await nextQueued(session.owner, project, task);
        if (!row || (await activeSession())?.token !== session.token)
          return Success;
        project = row.project;
        task = row.task;
        try {
          await sendQueuedRow(session, row, controller.signal);
        } catch (error) {
          if ((await activeSession())?.token !== session.token) return Success;
          const { status, message } = error as Error & {
            status?: number;
            code?: string;
          };
          if (authenticationFailure(error)) {
            // Bind the pause to this token. A late worker cannot invalidate a new sign-in.
            await SecureStore.setItemAsync("field-paused-token", session.token);
            return Success;
          }
          if (status === 400 || status === 409) {
            await markQueuedConflict(session.owner, row, message);
            continue;
          }
          // The signed-in UI reconciles changed project grants and reassigned snag repairs.
          // Other queued projects can still synchronize under their own grants.
          if (status === 403 || status === 404) continue;
          // A lost HTTP acknowledgment leaves the original operation available for retry.
          return Failed;
        }
        if ((await activeSession())?.token !== session.token) return Success;
        await delivered(session.owner, row);
      }
      return Failed;
    } catch {
      return Failed;
    } finally {
      clearTimeout(timeout);
    }
  });
}

let registration = Promise.resolve(false);
export function configureBackgroundDelivery(enabled: boolean) {
  registration = registration
    .catch(() => false)
    .then(async () => {
      if (!scheduler || !tasks) return false;
      if (!enabled) {
        if (await tasks.isTaskRegisteredAsync(taskName))
          await scheduler.unregisterTaskAsync(taskName);
        return false;
      }
      await scheduler.registerTaskAsync(taskName, { minimumInterval: 15 });
      return tasks.isTaskRegisteredAsync(taskName);
    });
  return registration;
}
