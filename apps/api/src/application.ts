import "reflect-metadata";
import { Module, Catch, ArgumentsHost, ExceptionFilter } from "@nestjs/common";
import { NestFactory, APP_GUARD } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { ZodError } from "zod";
import { toNodeHandler } from "better-auth/node";
import type { IncomingMessage, ServerResponse } from "node:http";
import { auth, trustedOrigins } from "./config.ts";
import { identity } from "./access.ts";
import { HttpException } from "@nestjs/common";
import { PilotController } from "./controller.ts";
import { TransferController } from "./transfer.ts";
import { DocumentsController } from "./documents.ts";
import {
  ContractorCopyController,
  ContractorInboxController,
} from "./contractor-copies.ts";
import { DocumentApprovalsController } from "./document-approvals.ts";
import { WorkflowInboxController } from "./workflow-inbox.ts";
import { BoqController } from "./boq.ts";
import { RateAnalysesController } from "./rate-analyses.ts";
import { ReceivablesController } from "./receivables.ts";
import { CustomerReceiptsController } from "./customer-receipts.ts";
import { CostCodesController } from "./cost-codes.ts";
import { ProjectBudgetsController } from "./project-budgets.ts";
import { ContractorVariationsController } from "./contractor-variations.ts";
import { PaymentCertificatesController } from "./payment-certificates.ts";
import { PaymentDisbursementsController } from "./payment-disbursements.ts";
import { CashFlowController } from "./cash-flow.ts";
import { ProjectEstimatesController } from "./project-estimates.ts";
import { ContractorContractsController } from "./contractor-contracts.ts";
import { SupplierPaymentsController } from "./supplier-payments.ts";
import { ContractorFinalAccountsController } from "./contractor-final-accounts.ts";
import { ProfitabilityController } from "./profitability.ts";
import { FinancialReconciliationController } from "./financial-reconciliation.ts";
import { ContractorPerformanceController } from "./contractor-performance.ts";
import { ExportsController } from "./exports.ts";
import { ControlTowerController } from "./control-tower.ts";
import { ProjectIntelligenceController } from "./project-intelligence.ts";
import {
  ArchivalGuard,
  EnterpriseController,
  ExternalIntegrationController,
  HandoverPackagesController,
} from "./handover-enterprise.ts";
import { SecurityOpsController, OpsController } from "./security-ops.ts";
import { ProjectExecutionController } from "./project-execution.ts";
import { CostForecastsController } from "./cost-forecasts.ts";
import { ExpendituresController } from "./expenditures.ts";
import { MeasurementsController } from "./measurements.ts";
import { ContractorsController, SuppliersController } from "./contractors.ts";
import { WorkOrdersController } from "./work-orders.ts";
import { ContractorBillsController } from "./contractor-bills.ts";
import { BillReconciliationController } from "./bill-reconciliation.ts";
import { RetentionController } from "./retention.ts";
import { MaterialsController } from "./materials.ts";
import { RequisitionsController } from "./requisitions.ts";
import { QuotationRequestsController } from "./rfqs.ts";
import { SupplierOffersController } from "./supplier-offers.ts";
import { PurchaseOrdersController } from "./purchase-orders.ts";
import { ReceivingController } from "./receiving.ts";
import { DeliverySchedulesController } from "./delivery-schedules.ts";
import { ProjectCalendarsController } from "./project-calendars.ts";
import { ActivityNetworkController } from "./activity-network.ts";
import { ScheduleExchangeController } from "./schedule-exchange.ts";
import { PlanningResourcesController } from "./planning-resources.ts";
import { AttendanceController } from "./attendance.ts";
import { ProductivityController } from "./productivity.ts";
import { InspectionsController } from "./inspections.ts";
import { MaterialTestsController } from "./material-tests.ts";
import { NonconformancesController } from "./nonconformances.ts";
import { CorrectiveActionsController } from "./corrective-actions.ts";
import { SnagListsController } from "./snag-lists.ts";
import { WarrantiesController } from "./warranties.ts";
import { CertificatesController } from "./certificates.ts";
import { HandoverChecklistsController } from "./handover-checklists.ts";
import { FinalInspectionsController } from "./final-inspections.ts";
import { SafetyObservationsController } from "./safety-observations.ts";
import { MeetingsController } from "./meetings.ts";
import { TransmittalsController } from "./transmittals.ts";
import { SubmittalsController } from "./submittals.ts";
import { InformationRequestsController } from "./information-requests.ts";
import { WorkPermitsController } from "./work-permits.ts";
import { SafetyIncidentsController } from "./safety-incidents.ts";
import { DefectsController } from "./defects.ts";
import { EquipmentController } from "./equipment.ts";
import { MaintenanceController } from "./maintenance.ts";
import { RentalController } from "./rentals.ts";
import { StockDispatchController } from "./stock-dispatches.ts";
import { StockCountController } from "./stock-counts.ts";
import { BatchHistoryController } from "./batch-history.ts";
import { ReorderController } from "./reorder.ts";
import { SupplierInvoicesController } from "./supplier-invoices.ts";
import { MaterialUseController } from "./material-use.ts";
@Catch(ZodError)
class InvalidInput implements ExceptionFilter {
  catch(e: ZodError, host: ArgumentsHost) {
    host
      .switchToHttp()
      .getResponse()
      .status(400)
      .json({
        message: e.issues
          .map((i) => i.path.join(".") + " " + i.message)
          .join("; "),
      });
  }
}
@Module({
  controllers: [
    PilotController,
    DocumentsController,
    ContractorCopyController,
    ContractorInboxController,
    DocumentApprovalsController,
    WorkflowInboxController,
    TransferController,
    BoqController,
    RateAnalysesController,
    ReceivablesController,
    CustomerReceiptsController,
    CostCodesController,
    ProjectBudgetsController,
    ExpendituresController,
    ContractorVariationsController,
    PaymentCertificatesController,
    PaymentDisbursementsController,
    CashFlowController,
    ProjectEstimatesController,
    ContractorContractsController,
    SupplierPaymentsController,
    ContractorFinalAccountsController,
    ProfitabilityController,
    FinancialReconciliationController,
    ContractorPerformanceController,
    ControlTowerController,
    ProjectIntelligenceController,
    HandoverPackagesController,
    EnterpriseController,
    ExternalIntegrationController,
    SecurityOpsController,
    OpsController,
    ProjectExecutionController,
    ExportsController,
    CostForecastsController,
    MeasurementsController,
    ContractorsController,
    SuppliersController,
    WorkOrdersController,
    ContractorBillsController,
    BillReconciliationController,
    RetentionController,
    MaterialsController,
    RequisitionsController,
    QuotationRequestsController,
    SupplierOffersController,
    PurchaseOrdersController,
    ReceivingController,
    DeliverySchedulesController,
    ProjectCalendarsController,
    ActivityNetworkController,
    ScheduleExchangeController,
    PlanningResourcesController,
    AttendanceController,
    ProductivityController,
    InspectionsController,
    MaterialTestsController,
    NonconformancesController,
    CorrectiveActionsController,
    SnagListsController,
    WarrantiesController,
    CertificatesController,
    HandoverChecklistsController,
    FinalInspectionsController,
    SafetyObservationsController,
    SafetyIncidentsController,
    WorkPermitsController,
    InformationRequestsController,
    SubmittalsController,
    MeetingsController,
    TransmittalsController,
    DefectsController,
    EquipmentController,
    MaintenanceController,
    RentalController,
    StockDispatchController,
    StockCountController,
    BatchHistoryController,
    ReorderController,
    SupplierInvoicesController,
    MaterialUseController,
  ],
  providers: [{ provide: APP_GUARD, useClass: ArchivalGuard }],
})
class PilotModule {}
export async function createApplication() {
  const app = await NestFactory.create<NestExpressApplication>(PilotModule, {
    bodyParser: false,
  });
  app.disable("x-powered-by");
  app.use(
    async (
      req: IncomingMessage,
      res: ServerResponse,
      next: (error?: unknown) => void,
    ) => {
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("X-Frame-Options", "DENY");
      res.setHeader("Referrer-Policy", "no-referrer");
      res.setHeader("Vary", "Origin");
      const site = req.headers.origin;
      if (site && trustedOrigins.has(site)) {
        res.setHeader("Access-Control-Allow-Origin", site);
        res.setHeader("Access-Control-Allow-Credentials", "true");
        res.setHeader(
          "Access-Control-Allow-Methods",
          "GET, HEAD, POST, OPTIONS",
        );
        res.setHeader(
          "Access-Control-Allow-Headers",
          "Authorization, Content-Type, X-API-Key",
        );
        res.setHeader(
          "Access-Control-Expose-Headers",
          "Set-Auth-Token, Retry-After, Content-Disposition",
        );
        if (req.method === "OPTIONS") {
          res.writeHead(204);
          return res.end();
        }
      }
      if (
        req.method !== "GET" &&
        req.headers.origin &&
        !trustedOrigins.has(req.headers.origin)
      ) {
        res.writeHead(403);
        return res.end();
      }
      if (req.url?.startsWith("/api/auth/")) {
        const path = req.url.split("?")[0];
        if (
          ![
            "/api/auth/sign-in/email",
            "/api/auth/sign-up/email",
            "/api/auth/sign-out",
          ].includes(path)
        ) {
          try {
            await identity(req);
          } catch (error) {
            if (!(error instanceof HttpException)) return next(error);
            res.writeHead(error.getStatus(), {
              "Content-Type": "application/json",
            });
            return res.end(JSON.stringify(error.getResponse()));
          }
        }
        return toNodeHandler(auth)(req, res);
      }
      next();
    },
  );
  app.useBodyParser("raw", {
    type: (req: IncomingMessage) =>
      req.method === "POST" &&
      /^\/v1\/projects\/[^/?]+\/documents\/?(?:\?|$)/.test(req.url ?? "") &&
      req.headers["content-type"]?.split(";")[0].trim().toLowerCase() ===
        "application/octet-stream",
    inflate: false,
    limit: 4_502_049,
  });
  app.useBodyParser("json", { limit: "6mb" });
  app.useGlobalFilters(new InvalidInput());
  await app.init();
  return app;
}
