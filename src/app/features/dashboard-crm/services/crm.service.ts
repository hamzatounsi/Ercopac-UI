import { Injectable } from '@angular/core';
import { HttpClient, HttpParams, HttpResponse } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from 'src/environments/environment';
import { AuthService } from 'src/app/core/auth/auth.service';
import { CrmDashboard } from '../models/crm-dashboard.model';
import { CrmEquipmentType, CrmOpportunityEquipment, CrmEquipmentReport, CrmReportSchedule } from '../models/crm-equipment.model';
import { CrmPipelineStage } from '../models/crm-pipeline-stage.model';
import { CrmLead } from '../models/crm-lead.model';
import { CrmOpportunity } from '../models/crm-opportunity.model';
import { CrmAccount } from '../models/crm-account.model';
import { CrmBusinessCardMatch, CrmBusinessCardSaveResult, CrmCardAccountDraft } from '../models/crm-business-card.model';
import { CrmActivity } from '../models/crm-activity.model';
import { CrmAnalytics } from '../models/crm-analytics.model';
import { CrmManagerTeamMember, CrmManagerView, CrmOpportunityAttachment, CrmOpportunityHistory,
  CrmOpportunityNote, CrmOpportunityStageHistory, CrmReports, CrmSupplyCategory, CrmUser, CrmNotificationPreference, CrmIndustry } from '../models/crm-detail.model';

@Injectable({ providedIn: 'root' })
export class CrmService {
  private base = `${environment.apiUrl}/crm/organisations`;
  constructor(private http: HttpClient, private auth: AuthService) {}

  getOrgIdFromToken(): number { return this.auth.getOrganisationId() ?? 0; }
  private url(orgId: number): string { return `${this.base}/${orgId}`; }

  getDashboard(orgId: number): Observable<CrmDashboard> { return this.http.get<CrmDashboard>(`${this.url(orgId)}/dashboard`); }
  getReports(orgId: number): Observable<CrmReports> { return this.http.get<CrmReports>(`${this.url(orgId)}/reports`); }
  getAnalytics(orgId: number, opportunityType?: string): Observable<CrmAnalytics> {
    let params = new HttpParams();
    if (opportunityType) params = params.set('opportunityType', opportunityType);
    return this.http.get<CrmAnalytics>(`${this.url(orgId)}/analytics`, { params });
  }
  // Dans crm.service.ts, ajoute cette méthode

/**
 * Envoyer une notification aux membres de l'équipe
 */

sendOpportunityNotification(orgId: number, dto: {
  opportunityId: number;
  opportunityName: string;
  recipientUserIds: number[];
  subject: string;
  message: string;
  channel: string;
  severity: string;
}): Observable<any> {
  return this.http.post(`${this.url(orgId)}/notifications`, dto);
}

  getCrmUsers(orgId: number): Observable<CrmUser[]> { return this.http.get<CrmUser[]>(`${this.url(orgId)}/users`); }
  getNotificationPreferences(orgId: number): Observable<CrmNotificationPreference> { return this.http.get<CrmNotificationPreference>(`${this.url(orgId)}/notification-preferences`); }
  saveNotificationPreferences(orgId: number, dto: CrmNotificationPreference): Observable<CrmNotificationPreference> { return this.http.put<CrmNotificationPreference>(`${this.url(orgId)}/notification-preferences`, dto); }
  getOpportunityTeamUsers(orgId: number): Observable<CrmUser[]> { return this.http.get<CrmUser[]>(`${this.url(orgId)}/opportunities/team-users`); }
  getEquipmentTypes(orgId:number, includeInactive=false):Observable<CrmEquipmentType[]>{const params=includeInactive?new HttpParams().set('includeInactive','true'):undefined;return this.http.get<CrmEquipmentType[]>(`${this.url(orgId)}/equipment-types`,{params});}
  createEquipmentType(orgId:number,dto:CrmEquipmentType):Observable<CrmEquipmentType>{return this.http.post<CrmEquipmentType>(`${this.url(orgId)}/equipment-types`,dto);}
  updateEquipmentType(orgId:number,id:number,dto:CrmEquipmentType):Observable<CrmEquipmentType>{return this.http.put<CrmEquipmentType>(`${this.url(orgId)}/equipment-types/${id}`,dto);}
  deleteEquipmentType(orgId:number,id:number):Observable<void>{return this.http.delete<void>(`${this.url(orgId)}/equipment-types/${id}`);}
  getOpportunityEquipment(orgId:number,id:number):Observable<CrmOpportunityEquipment[]>{return this.http.get<CrmOpportunityEquipment[]>(`${this.url(orgId)}/opportunities/${id}/equipment`);}
  saveOpportunityEquipment(orgId:number,id:number,items:CrmOpportunityEquipment[]):Observable<CrmOpportunityEquipment[]>{return this.http.put<CrmOpportunityEquipment[]>(`${this.url(orgId)}/opportunities/${id}/equipment`,items);}
  getEquipmentReport(orgId:number,stage?:string,type?:string):Observable<CrmEquipmentReport>{let params=new HttpParams();if(stage&&stage!=='all')params=params.set('stage',stage);if(type&&type!=='all')params=params.set('type',type);return this.http.get<CrmEquipmentReport>(`${this.url(orgId)}/equipment-reports`,{params});}
  getReportSchedules(orgId:number):Observable<CrmReportSchedule[]>{return this.http.get<CrmReportSchedule[]>(`${this.url(orgId)}/report-schedules`);}
  createReportSchedule(orgId:number,dto:CrmReportSchedule):Observable<CrmReportSchedule>{return this.http.post<CrmReportSchedule>(`${this.url(orgId)}/report-schedules`,dto);}
  updateReportSchedule(orgId:number,id:number,dto:CrmReportSchedule):Observable<CrmReportSchedule>{return this.http.put<CrmReportSchedule>(`${this.url(orgId)}/report-schedules/${id}`,dto);}
  deleteReportSchedule(orgId:number,id:number):Observable<void>{return this.http.delete<void>(`${this.url(orgId)}/report-schedules/${id}`);}

  getAccounts(orgId: number, search?: string): Observable<CrmAccount[]> {
    let params = new HttpParams(); if (search?.trim()) params = params.set('search', search.trim());
    return this.http.get<CrmAccount[]>(`${this.url(orgId)}/accounts`, { params });
  }
  getAccount(orgId: number, id: number): Observable<CrmAccount> { return this.http.get<CrmAccount>(`${this.url(orgId)}/accounts/${id}`); }
  createAccount(orgId: number, dto: CrmAccount): Observable<CrmAccount> { return this.http.post<CrmAccount>(`${this.url(orgId)}/accounts`, dto); }
  updateAccount(orgId: number, id: number, dto: CrmAccount): Observable<CrmAccount> { return this.http.put<CrmAccount>(`${this.url(orgId)}/accounts/${id}`, dto); }
  deleteAccount(orgId: number, id: number): Observable<void> { return this.http.delete<void>(`${this.url(orgId)}/accounts/${id}`); }
  getIndustries(orgId: number, includeInactive = false): Observable<CrmIndustry[]> {
    const params = includeInactive ? new HttpParams().set('includeInactive', 'true') : undefined;
    return this.http.get<CrmIndustry[]>(`${this.url(orgId)}/industries`, { params });
  }
  createIndustry(orgId: number, dto: CrmIndustry): Observable<CrmIndustry> { return this.http.post<CrmIndustry>(`${this.url(orgId)}/industries`, dto); }
  updateIndustry(orgId: number, id: number, dto: CrmIndustry): Observable<CrmIndustry> { return this.http.put<CrmIndustry>(`${this.url(orgId)}/industries/${id}`, dto); }
  deleteIndustry(orgId: number, id: number): Observable<void> { return this.http.delete<void>(`${this.url(orgId)}/industries/${id}`); }

  getStages(orgId: number): Observable<CrmPipelineStage[]> { return this.http.get<CrmPipelineStage[]>(`${this.url(orgId)}/stages`); }
  createStage(orgId: number, dto: CrmPipelineStage): Observable<CrmPipelineStage> { return this.http.post<CrmPipelineStage>(`${this.url(orgId)}/stages`, dto); }
  updateStage(orgId: number, id: number, dto: CrmPipelineStage): Observable<CrmPipelineStage> { return this.http.put<CrmPipelineStage>(`${this.url(orgId)}/stages/${id}`, dto); }
  deleteStage(orgId: number, id: number): Observable<void> { return this.http.delete<void>(`${this.url(orgId)}/stages/${id}`); }

  getOrganisationCategories(orgId: number): Observable<CrmSupplyCategory[]> { return this.http.get<CrmSupplyCategory[]>(`${this.url(orgId)}/categories`); }

  getLeads(orgId: number, search?: string, status?: string, accountId?: number): Observable<CrmLead[]> {
    let params = new HttpParams();
    if (search?.trim()) params = params.set('search', search.trim());
    if (status?.trim()) params = params.set('status', status.trim());
    if (accountId) params = params.set('accountId', accountId);
    return this.http.get<CrmLead[]>(`${this.url(orgId)}/leads`, { params });
  }
    // ✅ Modified to support both BP and CS types
  getSalesDashboard(orgId: number, opportunityType?: string): Observable<any> {
    let params = new HttpParams();
    if (opportunityType) {
      params = params.set('opportunityType', opportunityType);
    }
    return this.http.get<any>(`${this.url(orgId)}/sales-dashboard`, { params });
  }
  getLead(orgId: number, id: number): Observable<CrmLead> { return this.http.get<CrmLead>(`${this.url(orgId)}/leads/${id}`); }
  getLeadActivities(orgId: number, id: number): Observable<CrmActivity[]> { return this.http.get<CrmActivity[]>(`${this.url(orgId)}/leads/${id}/activities`); }
  addLeadActivity(orgId: number, id: number, description: string): Observable<CrmActivity> { return this.http.post<CrmActivity>(`${this.url(orgId)}/leads/${id}/activities`, { description }); }
  createLead(orgId: number, dto: CrmLead): Observable<CrmLead> { return this.http.post<CrmLead>(`${this.url(orgId)}/leads`, dto); }
  /** Business card scanner: existing accounts matching the card, and leads already using its e-mail. */
  matchBusinessCard(orgId: number, query: { company?: string; website?: string; email?: string }): Observable<CrmBusinessCardMatch> {
    let params = new HttpParams();
    for (const [key, value] of Object.entries(query)) if (value && value.trim()) params = params.set(key, value.trim());
    return this.http.get<CrmBusinessCardMatch>(`${this.url(orgId)}/business-card/match`, { params });
  }
  /** Creates the lead and, when no account is selected, reuses or creates its account in the same transaction. */
  createLeadFromBusinessCard(orgId: number, lead: CrmLead, account: CrmCardAccountDraft | null): Observable<CrmBusinessCardSaveResult> {
    return this.http.post<CrmBusinessCardSaveResult>(`${this.url(orgId)}/business-card/leads`, { lead, account });
  }
  updateLead(orgId: number, id: number, dto: CrmLead): Observable<CrmLead> { return this.http.put<CrmLead>(`${this.url(orgId)}/leads/${id}`, dto); }
  deleteLead(orgId: number, id: number): Observable<void> { return this.http.delete<void>(`${this.url(orgId)}/leads/${id}`); }
  convertLead(orgId: number, leadId: number, stageId: number | null): Observable<CrmOpportunity> {
    return this.http.post<CrmOpportunity>(`${this.url(orgId)}/leads/${leadId}/convert`, { stageId });
  }

  getOpportunities(orgId: number, filters: { ownerId?: number; accountId?: number; leadId?: number; stageId?: number } = {}): Observable<CrmOpportunity[]> {
    let params = new HttpParams(); Object.entries(filters).forEach(([key, value]) => { if (value) params = params.set(key, value); });
    return this.http.get<CrmOpportunity[]>(`${this.url(orgId)}/opportunities`, { params });
  }
  getOpportunity(orgId: number, id: number): Observable<CrmOpportunity> { return this.http.get<CrmOpportunity>(`${this.url(orgId)}/opportunities/${id}`); }
  createOpportunity(orgId: number, dto: CrmOpportunity): Observable<CrmOpportunity> { return this.http.post<CrmOpportunity>(`${this.url(orgId)}/opportunities`, dto); }
  updateOpportunity(orgId: number, id: number, dto: CrmOpportunity): Observable<CrmOpportunity> { return this.http.put<CrmOpportunity>(`${this.url(orgId)}/opportunities/${id}`, dto); }
  updateOpportunityTeam(orgId: number, id: number, userIds: number[]): Observable<CrmOpportunity> {
    return this.http.put<CrmOpportunity>(`${this.url(orgId)}/opportunities/${id}/team`, { userIds });
  }
  changeStage(orgId: number, id: number, stageId: number): Observable<CrmOpportunity> { return this.http.patch<CrmOpportunity>(`${this.url(orgId)}/opportunities/${id}/stage`, { stageId }); }
  deleteOpportunity(orgId: number, id: number): Observable<void> { return this.http.delete<void>(`${this.url(orgId)}/opportunities/${id}`); }
  markWon(orgId: number, id: number): Observable<CrmOpportunity> { return this.http.post<CrmOpportunity>(`${this.url(orgId)}/opportunities/${id}/won`, {}); }
  markLost(orgId: number, id: number): Observable<CrmOpportunity> { return this.http.post<CrmOpportunity>(`${this.url(orgId)}/opportunities/${id}/lost`, {}); }

  getNotes(orgId: number, id: number): Observable<CrmOpportunityNote[]> { return this.http.get<CrmOpportunityNote[]>(`${this.url(orgId)}/opportunities/${id}/notes`); }
  addNote(orgId: number, id: number, content: string): Observable<CrmOpportunityNote> { return this.http.post<CrmOpportunityNote>(`${this.url(orgId)}/opportunities/${id}/notes`, { content }); }
  updateNote(orgId: number, id: number, noteId: number, content: string): Observable<CrmOpportunityNote> { return this.http.put<CrmOpportunityNote>(`${this.url(orgId)}/opportunities/${id}/notes/${noteId}`, { content }); }
  deleteNote(orgId: number, id: number, noteId: number): Observable<void> { return this.http.delete<void>(`${this.url(orgId)}/opportunities/${id}/notes/${noteId}`); }
  getAttachments(orgId: number, id: number): Observable<CrmOpportunityAttachment[]> { return this.http.get<CrmOpportunityAttachment[]>(`${this.url(orgId)}/opportunities/${id}/attachments`); }
  uploadAttachment(orgId: number, id: number, file: File): Observable<CrmOpportunityAttachment> {
    const body = new FormData(); body.append('file', file); return this.http.post<CrmOpportunityAttachment>(`${this.url(orgId)}/opportunities/${id}/attachments`, body);
  }
  downloadAttachment(orgId: number, id: number, attachmentId: number): Observable<HttpResponse<Blob>> {
    return this.http.get(`${this.url(orgId)}/opportunities/${id}/attachments/${attachmentId}`, { observe: 'response', responseType: 'blob' });
  }
  deleteAttachment(orgId: number, id: number, attachmentId: number): Observable<void> { return this.http.delete<void>(`${this.url(orgId)}/opportunities/${id}/attachments/${attachmentId}`); }
  getHistory(orgId: number, id: number): Observable<CrmOpportunityHistory[]> { return this.http.get<CrmOpportunityHistory[]>(`${this.url(orgId)}/opportunities/${id}/history`); }
  getStageHistory(orgId: number, id: number): Observable<CrmOpportunityStageHistory[]> { return this.http.get<CrmOpportunityStageHistory[]>(`${this.url(orgId)}/opportunities/${id}/stage-history`); }

  getManagerView(orgId: number, year: number): Observable<CrmManagerView> { return this.http.get<CrmManagerView>(`${this.url(orgId)}/manager`, { params: { year } }); }
  saveTarget(orgId: number, userId: number, year: number, amount: number, currency = 'EUR'): Observable<CrmManagerTeamMember> {
    return this.http.put<CrmManagerTeamMember>(`${this.url(orgId)}/manager/targets/${userId}`, { amount, currency }, { params: { year } });
  }
   // ✅ Archiver une opportunité
  archiveOpportunity(orgId: number, id: number): Observable<void> {
    return this.http.patch<void>(`/api/crm/organisations/${orgId}/opportunities/${id}/archive`, {});
  }

  // ✅ Récupérer les opportunités archivées
  getArchivedOpportunities(orgId: number): Observable<CrmOpportunity[]> {
    return this.http.get<CrmOpportunity[]>(`/api/crm/organisations/${orgId}/opportunities/archived`);
  }

  // ✅ Restaurer une opportunité archivée
  restoreOpportunity(orgId: number, id: number): Observable<void> {
    return this.http.patch<void>(`/api/crm/organisations/${orgId}/opportunities/${id}/restore`, {});
  }
   getLostReasons(orgId: number): Observable<any[]> {
    return this.http.get<any[]>(`${this.url(orgId)}/lost-reasons`);
  }
  createLostReason(orgId: number, dto: any): Observable<any> {
    return this.http.post(`${this.url(orgId)}/lost-reasons`, dto);
  }
  updateLostReason(orgId: number, id: number, dto: any): Observable<any> {
    return this.http.put(`${this.url(orgId)}/lost-reasons/${id}`, dto);
  }
  deleteLostReason(orgId: number, id: number): Observable<void> {
    return this.http.delete<void>(`${this.url(orgId)}/lost-reasons/${id}`);
  }
}
