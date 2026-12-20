// Server-only public disclosure values. A deployer must approve the values together.
export function publicPolicy(env = process.env) {
  if (["development", "test"].includes(env.NODE_ENV) && !env.PRIVACY_APPROVED) {
    return {
      operator: "Construction OS local development",
      email: "support@localhost.test",
      records:
        "Local test records are kept for the lifetime of the disposable workspace.",
      backups: "Local test backups follow the disposable workspace lifetime.",
    };
  }
  const email = supportEmail(env.SUPPORT_EMAIL);
  const operator = operatorName(env.PRIVACY_OPERATOR);
  function days(key) {
    const value = env[key] ?? "";
    if (!/^[1-9]\d{0,4}$/.test(value))
      throw Error(
        key + " requires an approved, positive whole number of days.",
      );
    return Number(value);
  }
  const records = days("PROJECT_RETENTION_DAYS"),
    backups = days("BACKUP_RETENTION_DAYS");
  if (env.PRIVACY_APPROVED !== "true")
    throw Error(
      "Set PRIVACY_APPROVED=true only after the operator approves these published terms.",
    );
  return {
    operator,
    email,
    records: `The operator retains issued project records, financial records and their audit history for ${records} days after project closure. A legal hold extends retention until the hold is released.`,
    backups: `Database backup copies are retained for ${backups} days from creation. Erasure from active records takes effect before those backups expire.`,
  };
}

export function supportEmail(input) {
  const email = input?.trim() ?? "";
  const domain = email.split("@")[1] ?? "";
  if (
    email.length > 254 ||
    !/^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\.)+[A-Za-z]{2,}$/.test(
      email,
    ) ||
    /(?:^|\.)(?:example\.(?:com|org|net)|localhost|test|invalid|example|local|internal)$/i.test(
      domain,
    )
  )
    throw Error(
      "SUPPORT_EMAIL requires a monitored, deliverable support address.",
    );
  return email;
}
export function operatorName(input) {
  const operator = input?.trim() ?? "";
  if (
    operator.length < 2 ||
    operator.length > 160 ||
    /[<>\r\n]|\b(?:placeholder|todo|tbd|example|your company)\b/i.test(operator)
  )
    throw Error(
      "PRIVACY_OPERATOR requires the actual developer or operator name.",
    );
  return operator;
}
