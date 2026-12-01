import 'server-only';

import { getDbPool } from '@/lib/db/pool';
import { withDatabaseUser } from '@/lib/db/transaction';
import { CatalogService } from '@/modules/catalog/catalog.service';
import type { ScoreBreakdown } from '@/modules/shared/scoring-calculator/prospect-scoring.calculator';
import type { AuthenticatedUserContext } from '@/types/database.types';
import type {
  ActivePromoOptionDto,
  AvailableUnitOptionDto,
  FollowUpTaskDto,
  LeadActivityDto,
  LeadAssignmentHistoryDto,
  LeadBookingSummaryDto,
  LeadDetailDto,
  LeadDetailProjectOption,
  LeadDetailPropertyTypeOption,
  LeadKprSummaryDto,
  LeadPipelineHistoryDto,
  LeadScheduleOptionDto,
  LeadScoreHistoryDto,
  LeadSiteVisitDto,
  ReassignSalesOptionDto,
} from '@/components/leads/LeadDetailClient';
import type {
  ActivityChannel,
  BookingStatus,
  InteractionResponse,
  KprApplicationStatus,
  KprStage,
  LeadSource,
  LeadTemperature,
  PaymentMethod,
  PaymentReadiness,
  PipelineStage,
  PromoType,
  PurchaseTimeline,
  ScheduleStatus,
  ScheduleType,
  SiteVisitOutcome,
  SiteVisitStatus,
  TaskPriority,
  TaskSource,
  TaskStatus,
} from '@/types/database.types';

export const LeadsReadService = {
  async getDetail(actor: AuthenticatedUserContext, leadId: string) {
    const data = await withDatabaseUser(getDbPool(), actor.userId, async (db) => {
      const [lead, activities, tasks, visits, scoreHistories, pipelineHistories, assignmentHistories, bookings, projects, propertyTypes, teams, staff, promos, schedules, kprs] = await Promise.all([
        db.query<{
          id: string; full_name: string; email: string | null; phone: string; occupation: string | null;
          preferred_city: string | null; preferred_project_id: string | null; preferred_property_type_id: string | null;
          preferred_payment_method: string | null; budget_amount: number | string; purchase_timeline: string;
          payment_readiness: string; lead_source: string; lead_temperature: string; pipeline_stage: string;
          prospect_score: number | string; score_breakdown: Partial<ScoreBreakdown> | null; assigned_sales_id: string;
          team_id: string; lost_reason: string | null; last_interaction_at: string | null; created_at: string; updated_at: string;
        }>(
          `SELECT id, full_name, email, phone, occupation, preferred_city, preferred_project_id,
                  preferred_property_type_id, preferred_payment_method, budget_amount,
                  purchase_timeline, payment_readiness, lead_source, lead_temperature,
                  pipeline_stage, prospect_score, score_breakdown, assigned_sales_id,
                  team_id, lost_reason, last_interaction_at, created_at, updated_at
           FROM public.leads WHERE id = $1`,
          [leadId]
        ),
        db.query<{ id: string; sales_id: string; channel: string; interaction_at: string; summary: string; customer_response: string }>(
          `SELECT id, sales_id, channel, interaction_at, summary, customer_response
           FROM public.lead_activities WHERE lead_id = $1 ORDER BY interaction_at DESC`, [leadId]
        ),
        db.query<{
          id: string; assigned_sales_id: string; related_schedule_id: string | null; related_kpr_application_id: string | null;
          title: string; description: string | null; due_at: string; priority: string; source_type: string; status: string;
          completion_notes: string | null; completed_at: string | null;
        }>(
          `SELECT id, assigned_sales_id, related_schedule_id, related_kpr_application_id,
                  title, description, due_at, priority, source_type, status,
                  completion_notes, completed_at
           FROM public.follow_up_tasks WHERE lead_id = $1 ORDER BY due_at ASC`, [leadId]
        ),
        db.query<{
          id: string; project_id: string; unit_id: string | null; sales_id: string; scheduled_at: string;
          preparation_notes: string | null; status: string; customer_interest_outcome: string | null;
          evaluation_notes: string | null; completed_at: string | null; unit_code: string | null;
        }>(
          `SELECT sv.id, sv.project_id, sv.unit_id, sv.sales_id, sv.scheduled_at,
                  sv.preparation_notes, sv.status, sv.customer_interest_outcome,
                  sv.evaluation_notes, sv.completed_at, u.unit_code
           FROM public.site_visits sv LEFT JOIN public.units u ON u.id = sv.unit_id
           WHERE sv.lead_id = $1 ORDER BY sv.scheduled_at DESC`, [leadId]
        ),
        db.query<{ id: string; old_score: number | string; new_score: number | string; old_temperature: string; new_temperature: string; trigger_source: string; calculated_at: string }>(
          `SELECT id, old_score, new_score, old_temperature, new_temperature, trigger_source, calculated_at
           FROM public.lead_score_histories WHERE lead_id = $1 ORDER BY calculated_at DESC`, [leadId]
        ),
        db.query<{ id: string; from_stage: string | null; to_stage: string; notes: string | null; lost_reason: string | null; changed_by: string | null; changed_at: string }>(
          `SELECT id, from_stage, to_stage, notes, lost_reason, changed_by, changed_at
           FROM public.lead_pipeline_histories WHERE lead_id = $1 ORDER BY changed_at DESC`, [leadId]
        ),
        db.query<{ id: string; from_sales_id: string | null; to_sales_id: string; from_team_id: string | null; to_team_id: string; reason: string; assigned_by: string; assigned_at: string }>(
          `SELECT id, from_sales_id, to_sales_id, from_team_id, to_team_id, reason, assigned_by, assigned_at
           FROM public.lead_assignment_histories WHERE lead_id = $1 ORDER BY assigned_at DESC`, [leadId]
        ),
        db.query<{ id: string; reference_number: string; unit_id: string; payment_method: string; agreed_final_price: number | string; booking_fee_amount: number | string; agreed_dp_total_amount: number | string; status: string; booked_at: string; expires_at: string; unit_code: string | null; project_id: string | null }>(
          `SELECT b.id, b.reference_number, b.unit_id, b.payment_method,
                  b.agreed_final_price, b.booking_fee_amount, b.agreed_dp_total_amount,
                  b.status, b.booked_at, b.expires_at, u.unit_code, u.project_id
           FROM public.bookings b LEFT JOIN public.units u ON u.id = b.unit_id
           WHERE b.lead_id = $1 ORDER BY b.booked_at DESC`, [leadId]
        ),
        db.query<{ id: string; code: string; name: string; city: string; status: string; developer_id: string; developer_name: string; developer_is_active: boolean }>(
          `SELECT p.id, p.code, p.name, p.city, p.status,
                  d.id AS developer_id, d.name AS developer_name,
                  d.is_active AS developer_is_active
           FROM public.property_projects p INNER JOIN public.developers d ON d.id = p.developer_id
           ORDER BY p.code ASC`
        ),
        db.query<{ id: string; project_id: string; code: string; name: string }>(
          `SELECT id, project_id, code, name FROM public.property_types
           WHERE is_active = true ORDER BY code ASC`
        ),
        db.query<{ id: string; code: string; name: string; is_active: boolean }>(
          `SELECT id, code, name, is_active FROM public.teams ORDER BY code ASC`
        ),
        db.query<{ profile_id: string; full_name: string; system_role: string; is_active: boolean; active_team_id: string | null; active_team_code: string | null; active_team_name: string | null }>(
          `SELECT profile_id, full_name, system_role, is_active, active_team_id,
                  active_team_code, active_team_name FROM public.v_staff_directory`
        ),
        db.query<{ id: string; project_id: string; property_type_id: string | null; code: string; name: string; promo_type: string; discount_value: number | string; bonus_description: string | null; start_date: string; end_date: string }>(
          `SELECT id, project_id, property_type_id, code, name, promo_type,
                  discount_value, bonus_description,
                  start_date::text AS start_date, end_date::text AS end_date
           FROM public.promotions WHERE is_active = true ORDER BY code ASC`
        ),
        db.query<{ id: string; booking_id: string; schedule_type: string; installment_number: number | string; title: string; scheduled_amount: number | string; due_date: string; status: string; booking_reference: string }>(
          `SELECT ps.id, ps.booking_id, ps.schedule_type, ps.installment_number,
                  ps.title, ps.scheduled_amount, ps.due_date, ps.status,
                  b.reference_number AS booking_reference
           FROM public.payment_schedules ps INNER JOIN public.bookings b ON b.id = ps.booking_id
           WHERE b.lead_id = $1 AND ps.status <> 'CANCELLED'
           ORDER BY ps.due_date ASC`, [leadId]
        ),
        db.query<{ id: string; reference_number: string; booking_id: string; bank_name: string; requested_loan_amount: number | string; approved_loan_amount: number | string | null; current_stage: string; application_status: string; booking_reference: string }>(
          `SELECT k.id, k.reference_number, k.booking_id, k.bank_name,
                  k.requested_loan_amount, k.approved_loan_amount, k.current_stage,
                  k.application_status, b.reference_number AS booking_reference
           FROM public.kpr_applications k INNER JOIN public.bookings b ON b.id = k.booking_id
           WHERE b.lead_id = $1 ORDER BY k.created_at DESC`, [leadId]
        ),
      ]);

      const leadRow = lead.rows[0];
      if (!leadRow) return null;
      return { leadRow, activityRows: activities.rows, taskRows: tasks.rows, visitRows: visits.rows, scoreRows: scoreHistories.rows, pipelineRows: pipelineHistories.rows, assignmentRows: assignmentHistories.rows, bookingRows: bookings.rows, projectRows: projects.rows, propertyTypeRows: propertyTypes.rows, teamRows: teams.rows, staffRows: staff.rows, promoRows: promos.rows, scheduleRows: schedules.rows, kprRows: kprs.rows };
    });

    if (!data) return null;
    const { leadRow, activityRows, taskRows, visitRows, scoreRows, pipelineRows, assignmentRows, bookingRows, projectRows, propertyTypeRows, teamRows, staffRows, promoRows, scheduleRows, kprRows } = data;
    const projectMap = new Map(projectRows.map((row) => [row.id, row]));
    const propertyTypeMap = new Map(propertyTypeRows.map((row) => [row.id, row]));
    const teamMap = new Map(teamRows.map((row) => [row.id, row]));
    const staffMap = new Map(staffRows.map((row) => [row.profile_id, row]));
    const scheduleMap = new Map(scheduleRows.map((row) => [row.id, row]));
    const kprMap = new Map(kprRows.map((row) => [row.id, row]));

    const assignedStaff = staffMap.get(leadRow.assigned_sales_id);
    const assignedTeam = teamMap.get(leadRow.team_id);
    const preferredProject = leadRow.preferred_project_id ? projectMap.get(leadRow.preferred_project_id) : undefined;
    const preferredType = leadRow.preferred_property_type_id ? propertyTypeMap.get(leadRow.preferred_property_type_id) : undefined;
    const lead: LeadDetailDto = {
      id: leadRow.id, fullName: leadRow.full_name, phone: leadRow.phone, email: leadRow.email,
      occupation: leadRow.occupation, leadSource: leadRow.lead_source as LeadSource,
      assignedSalesId: leadRow.assigned_sales_id, assignedSalesName: assignedStaff?.full_name ?? 'Sales FIM',
      teamId: leadRow.team_id, teamCode: assignedTeam?.code ?? assignedStaff?.active_team_code ?? '-',
      teamName: assignedTeam?.name ?? assignedStaff?.active_team_name ?? '-', budgetAmount: Number(leadRow.budget_amount),
      preferredCity: leadRow.preferred_city, preferredProjectId: leadRow.preferred_project_id,
      preferredProjectName: preferredProject?.name ?? null, preferredPropertyTypeId: leadRow.preferred_property_type_id,
      preferredPropertyTypeName: preferredType?.name ?? null, preferredPaymentMethod: leadRow.preferred_payment_method as PaymentMethod | null,
      purchaseTimeline: leadRow.purchase_timeline as PurchaseTimeline, paymentReadiness: leadRow.payment_readiness as PaymentReadiness,
      prospectScore: Number(leadRow.prospect_score), leadTemperature: leadRow.lead_temperature as LeadTemperature,
      scoreBreakdown: leadRow.score_breakdown ?? {}, pipelineStage: leadRow.pipeline_stage as PipelineStage,
      lostReason: leadRow.lost_reason, lastInteractionAt: leadRow.last_interaction_at, createdAt: leadRow.created_at, updatedAt: leadRow.updated_at,
    };

    const activities: LeadActivityDto[] = activityRows.map((row) => ({ id: row.id, salesId: row.sales_id, salesName: staffMap.get(row.sales_id)?.full_name ?? 'Staf FIM', channel: row.channel as ActivityChannel, interactionAt: row.interaction_at, summary: row.summary, customerResponse: row.customer_response as InteractionResponse }));
    const tasks: FollowUpTaskDto[] = taskRows.map((row) => {
      const schedule = row.related_schedule_id ? scheduleMap.get(row.related_schedule_id) : undefined;
      const kpr = row.related_kpr_application_id ? kprMap.get(row.related_kpr_application_id) : undefined;
      return { id: row.id, assignedSalesId: row.assigned_sales_id, assignedSalesName: staffMap.get(row.assigned_sales_id)?.full_name ?? 'Sales FIM', relatedScheduleId: row.related_schedule_id, relatedScheduleLabel: schedule ? `Tagihan: ${schedule.title} (${schedule.booking_reference})` : null, relatedKprApplicationId: row.related_kpr_application_id, relatedKprLabel: kpr ? `KPR: ${kpr.reference_number} (${kpr.bank_name})` : null, title: row.title, description: row.description, dueAt: row.due_at, priority: row.priority as TaskPriority, sourceType: row.source_type as TaskSource, status: row.status as TaskStatus, completionNotes: row.completion_notes, completedAt: row.completed_at };
    });
    const siteVisits: LeadSiteVisitDto[] = visitRows.map((row) => ({ id: row.id, projectId: row.project_id, projectName: projectMap.get(row.project_id)?.name ?? 'Proyek FIM', unitId: row.unit_id, unitCode: row.unit_code, salesName: staffMap.get(row.sales_id)?.full_name ?? 'Sales FIM', scheduledAt: row.scheduled_at, preparationNotes: row.preparation_notes, status: row.status as SiteVisitStatus, outcome: row.customer_interest_outcome as SiteVisitOutcome | null, evaluationNotes: row.evaluation_notes, completedAt: row.completed_at }));
    const scoreHistories: LeadScoreHistoryDto[] = scoreRows.map((row) => ({ id: row.id, oldScore: Number(row.old_score), newScore: Number(row.new_score), oldTemperature: row.old_temperature as LeadTemperature, newTemperature: row.new_temperature as LeadTemperature, triggerSource: row.trigger_source, calculatedAt: row.calculated_at }));
    const pipelineHistories: LeadPipelineHistoryDto[] = pipelineRows.map((row) => ({ id: row.id, fromStage: row.from_stage as PipelineStage | null, toStage: row.to_stage as PipelineStage, notes: row.notes, lostReason: row.lost_reason, changedByName: row.changed_by ? (staffMap.get(row.changed_by)?.full_name ?? 'Sistem') : 'Sistem Otomatis', changedAt: row.changed_at }));
    const assignmentHistories: LeadAssignmentHistoryDto[] = assignmentRows.map((row) => ({ id: row.id, fromSalesName: row.from_sales_id ? (staffMap.get(row.from_sales_id)?.full_name ?? 'Sales Sebelumnya') : null, toSalesName: staffMap.get(row.to_sales_id)?.full_name ?? 'Sales Tujuan', fromTeamCode: row.from_team_id ? (teamMap.get(row.from_team_id)?.code ?? null) : null, toTeamCode: teamMap.get(row.to_team_id)?.code ?? '-', reason: row.reason, assignedByName: staffMap.get(row.assigned_by)?.full_name ?? 'Admin/Supervisor', assignedAt: row.assigned_at }));
    const bookings: LeadBookingSummaryDto[] = bookingRows.map((row) => ({ id: row.id, referenceNumber: row.reference_number, unitId: row.unit_id, unitCode: row.unit_code ?? '-', projectName: row.project_id ? (projectMap.get(row.project_id)?.name ?? 'Proyek FIM') : 'Proyek FIM', paymentMethod: row.payment_method as PaymentMethod, agreedFinalPrice: Number(row.agreed_final_price), bookingFeeAmount: Number(row.booking_fee_amount), agreedDpTotalAmount: Number(row.agreed_dp_total_amount), status: row.status as BookingStatus, bookedAt: row.booked_at, expiresAt: row.expires_at }));
    const scheduleOptions: LeadScheduleOptionDto[] = scheduleRows.map((row) => ({ id: row.id, bookingId: row.booking_id, bookingRef: row.booking_reference, scheduleType: row.schedule_type as ScheduleType, installmentNumber: Number(row.installment_number), title: row.title, scheduledAmount: Number(row.scheduled_amount), dueDate: row.due_date, status: row.status as ScheduleStatus }));
    const kprApplications: LeadKprSummaryDto[] = kprRows.map((row) => ({ id: row.id, referenceNumber: row.reference_number, bookingId: row.booking_id, bookingRef: row.booking_reference, bankName: row.bank_name, requestedLoanAmount: Number(row.requested_loan_amount), approvedLoanAmount: row.approved_loan_amount === null ? null : Number(row.approved_loan_amount), currentStage: row.current_stage as KprStage, applicationStatus: row.application_status as KprApplicationStatus }));

    const catalogUnits = await CatalogService.listUnitCatalog({ status: 'AVAILABLE' });
    const availableUnits: AvailableUnitOptionDto[] = catalogUnits.filter((unit) => {
      const project = projectMap.get(unit.project_id);
      return project?.status === 'ACTIVE_SELLING' && project.developer_is_active;
    }).map((unit) => {
      const project = projectMap.get(unit.project_id);
      return { id: unit.id, projectId: unit.project_id, projectName: unit.project_name, developerId: project?.developer_id ?? '', developerName: project?.developer_name ?? 'Developer', propertyTypeId: unit.property_type_id, propertyTypeName: unit.property_type_name, unitCode: unit.unit_code, blockNumber: unit.block_number, catalogPrice: Number(unit.catalog_price) };
    });
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
    const activePromos: ActivePromoOptionDto[] = promoRows.filter((row) => row.start_date <= today && row.end_date >= today).map((row) => ({ id: row.id, projectId: row.project_id, propertyTypeId: row.property_type_id, code: row.code, name: row.name, promoType: row.promo_type as PromoType, discountValue: Number(row.discount_value), bonusDescription: row.bonus_description, startDate: row.start_date, endDate: row.end_date }));
    const projects: LeadDetailProjectOption[] = projectRows.map((row) => ({ id: row.id, code: row.code, name: row.name, city: row.city }));
    const propertyTypes: LeadDetailPropertyTypeOption[] = propertyTypeRows.map((row) => ({ id: row.id, projectId: row.project_id, code: row.code, name: row.name }));
    const activeTeamIds = new Set(teamRows.filter((row) => row.is_active).map((row) => row.id));
    const reassignSalesOptions: ReassignSalesOptionDto[] = actor.systemRole === 'SALES' ? [] : staffRows.filter((row) => row.system_role === 'SALES' && row.is_active && row.active_team_id && activeTeamIds.has(row.active_team_id) && row.profile_id !== lead.assignedSalesId && (actor.systemRole === 'ADMIN' || row.active_team_id === actor.activeTeamId)).map((row) => ({ id: row.profile_id, fullName: row.full_name, teamId: row.active_team_id as string, teamCode: row.active_team_code ?? '-', teamName: row.active_team_name ?? '-' })).sort((a, b) => a.fullName.localeCompare(b.fullName));

    return { lead, activities, tasks, siteVisits, scoreHistories, pipelineHistories, assignmentHistories, bookings, scheduleOptions, kprApplications, availableUnits, activePromos, projects, propertyTypes, reassignSalesOptions };
  },
};
