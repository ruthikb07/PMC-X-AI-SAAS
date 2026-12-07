export function localDateTime(date: Date, offset: number) {
  return new Date(date.getTime() + offset * 60000).toISOString().slice(0, 16);
}
export function offsetText(offset: number) {
  const absolute = Math.abs(offset);
  return (
    (offset < 0 ? "-" : "+") +
    String(Math.floor(absolute / 60)).padStart(2, "0") +
    ":" +
    String(absolute % 60).padStart(2, "0")
  );
}
export function siteTimestamp(time: string) {
  const entered = new Date(time);
  if (
    !Number.isFinite(entered.getTime()) ||
    localDateTime(entered, -entered.getTimezoneOffset()) !== time
  )
    throw Error("Enter a valid local date and time.");
  return time + ":00" + offsetText(-entered.getTimezoneOffset());
}
export function select(
  label: string,
  name: string,
  options: { id: string; name: string }[],
) {
  return (
    <label>
      {label}
      <select aria-label={label} name={name} required defaultValue="">
        <option value="" disabled>
          Choose an option
        </option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
    </label>
  );
}
