export default function MetricStrip({
  items,
  label,
}: {
  label: string;
  items: { label: string; value: string | number; detail?: string }[];
}) {
  return (
    <div className="metrics" role="group" aria-label={label}>
      {items.map((item) => (
        <div className="metric" key={item.label}>
          <span>{item.label}</span>
          <b>{item.value}</b>
          {item.detail && <small>{item.detail}</small>}
        </div>
      ))}
    </div>
  );
}
