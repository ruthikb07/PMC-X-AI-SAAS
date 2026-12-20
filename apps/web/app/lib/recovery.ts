const prefix = "cos:local-items:";
export function recoveryKey(owner: string, project: string, form: string) {
  return prefix + project + ":" + owner + ":" + form;
}
export function forgetLocalItems(project?: string) {
  try {
    const start = prefix + (project ? project + ":" : "");
    for (const key of Object.keys(sessionStorage)) {
      if (key.startsWith(start)) sessionStorage.removeItem(key);
    }
  } catch {
    // A browser that blocks storage must still permit sign-out.
  }
}
