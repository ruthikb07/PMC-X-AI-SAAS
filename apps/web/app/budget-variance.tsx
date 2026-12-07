type Entry = {
  id: string;
  reference: string;
  incurredOn: string;
  amount: string;
  codeRevision: number;
  codeName: string;
  document: string;
  documentRevision: number;
};
type Amounts = {
  budget: string | null;
  actual: string;
  variance: string | null;
};
export type Variance = {
  asOf: string;
  currencies: (Amounts & {
    currency: string;
    budgetRevision: number | null;
    lines: (Amounts & { code: string; name: string; entries: Entry[] })[];
  })[];
};

export function BudgetVariance({
  report,
  project,
}: {
  report?: Variance;
  project: string;
}) {
  return (
    <section aria-label="Budget variance">
      <h3>Budget variance</h3>
      {!report ? (
        <p role="status">
          Budget variance is unavailable from the current backend.
        </p>
      ) : (
        <>
          <p>
            Project to date ·{" "}
            <time dateTime={report.asOf}>
              {new Date(report.asOf).toLocaleString()}
            </time>
          </p>
          {report.currencies.length === 0 && (
            <p>No approved budget or posted expenditure.</p>
          )}
          {report.currencies.map((group) => (
            <div key={group.currency}>
              <h4>
                {group.currency} ·{" "}
                {group.budgetRevision === null
                  ? "No approved budget"
                  : "Approved budget R" + group.budgetRevision}
              </h4>
              <div
                className="boq-ledger"
                tabIndex={0}
                role="region"
                aria-label={group.currency + " variance details"}
              >
                <table
                  aria-label={group.currency + " budget variance by cost code"}
                >
                  <thead>
                    <tr>
                      {[
                        "Cost code",
                        "Budget",
                        "Actual",
                        "Budget less actual",
                        "Evidence",
                      ].map((label) => (
                        <th key={label} scope="col">
                          {label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {group.lines.map((line) => (
                      <tr key={line.code}>
                        <th scope="row" aria-label={line.code}>
                          {line.code}
                          <br />
                          {line.name}
                        </th>
                        <td>{line.budget ?? "No allowance"}</td>
                        <td>{line.actual}</td>
                        <td>{line.variance ?? "—"}</td>
                        <td>
                          {line.entries.length ? (
                            <details>
                              <summary>
                                {line.code} expenditure entries (
                                {line.entries.length})
                              </summary>
                              <ul>
                                {line.entries.map((e) => (
                                  <li key={e.id}>
                                    <a
                                      href={
                                        "/v1/projects/" +
                                        project +
                                        "/documents/" +
                                        e.document +
                                        "/" +
                                        e.documentRevision
                                      }
                                      target="_blank"
                                      rel="noreferrer"
                                      aria-label={
                                        e.reference +
                                        " evidence revision " +
                                        e.documentRevision
                                      }
                                    >
                                      {e.reference}
                                    </a>
                                    {" · "}
                                    {e.incurredOn}
                                    {" · "}
                                    {group.currency} {e.amount}
                                    {" · "}
                                    {e.codeName} R{e.codeRevision}
                                  </li>
                                ))}
                              </ul>
                            </details>
                          ) : (
                            "No posted entries"
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <th scope="row">Total · {group.currency}</th>
                      <td>{group.budget ?? "No approved budget"}</td>
                      <td>{group.actual}</td>
                      <td>{group.variance ?? "—"}</td>
                      <td />
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          ))}
        </>
      )}
    </section>
  );
}
