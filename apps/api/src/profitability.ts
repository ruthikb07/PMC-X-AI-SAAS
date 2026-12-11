import { Controller, Get, Header, Param, Req } from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import { identity, projectCapability, transaction } from "./access.ts";

@Controller("v1/projects/:p/profitability")
export class ProfitabilityController {
  @Get()
  @Header("Cache-Control", "private, no-store")
  async summary(@Req() req: IncomingMessage, @Param("p") p: string) {
    const user = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      await projectCapability(db, p, user.id, "commercial");

      const currencies = (
        await db.query(
          `SELECT currency,
            estimate_revision AS "estimateRevision",
            estimate_total::text AS "estimateTotal",
            budget_revision AS "budgetRevision",
            budget_total::text AS "budgetTotal",
            committed_cost::text AS "committedCost",
            actual_cost::text AS "actualCost",
            certified_contractor_gross::text AS "certifiedContractorGross",
            certified_contractor_tax::text AS "certifiedContractorTax",
            matched_supplier_net::text AS "matchedSupplierNet",
            matched_supplier_tax::text AS "matchedSupplierTax",
            cleared_cash_outflows::text AS "clearedCashOutflows",
            billed_revenue_net::text AS "billedRevenueNet",
            billed_revenue_tax::text AS "billedRevenueTax",
            billed_revenue_gross::text AS "billedRevenueGross",
            collected_cash::text AS "collectedCash",
            forecast_revision AS "forecastRevision",
            forecast_eac::text AS "forecastEac",
            forecast_etc::text AS "forecastEtc",
            actual_margin::text AS "actualMargin",
            actual_margin_percent::text AS "actualMarginPercent",
            cash_margin::text AS "cashMargin",
            forecast_margin_against_billed::text AS "forecastMargin",
            forecast_margin_percent::text AS "forecastMarginPercent",
            forecast_budget_variance::text AS "forecastBudgetVariance"
          FROM project_profitability_by_currency
          WHERE project_id = $1
          ORDER BY currency`,
          [p],
        )
      ).rows;

      return {
        asOf: new Date().toISOString(),
        basis: {
          earnedRevenueBasis:
            "Posted and non-reversed customer invoices net of tax (customer_invoice_register).",
          taxTreatment:
            "Output tax billed to clients and input tax on supplier invoices/contractor IPCs are reported separately and excluded from net earned margin.",
          actualCostBasis:
            "Posted and non-reversed project expenditures on cost codes (expenditure_register).",
          forecastBasis:
            "Latest manager-approved cost forecast Estimate at Completion (cost_forecasts); forecast margin is withheld when no approved forecast exists.",
        },
        currencies,
      };
    });
  }
}
