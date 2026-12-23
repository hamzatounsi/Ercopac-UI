import { Component, OnDestroy, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { forkJoin } from 'rxjs';
import { CrmAccount } from '../../models/crm-account.model';
import { CrmLead, CrmLeadStatus, emptyLead, LEAD_SOURCE_LABELS, LEAD_STATUS_LABELS } from '../../models/crm-lead.model';
import { CrmUser } from '../../models/crm-detail.model';
import { CrmPermissionsService } from '../../services/crm-permissions.service';
import { CrmService } from '../../services/crm.service';
import { CrmI18nService } from '../../services/crm-i18n.service';
import { CrmCountryService } from '../../services/crm-country.service';
import { BusinessCardOcrService } from '../../business-card/business-card-ocr.service';
import { BusinessCardScan } from '../../business-card/crm-business-card-scanner.component';
import { ParsedBusinessCard } from '../../business-card/business-card-parser';
import { CrmAccountCandidate, CrmCardAccountDraft, CrmDuplicateLead } from '../../models/crm-business-card.model';

/** Account detection after a business card scan. */
type CardAccountState = 'idle' | 'searching' | 'found' | 'multiple' | 'new' | 'error';

@Component({
  selector: 'app-crm-leads-page',
  templateUrl: './crm-leads-page.component.html',
  styleUrls: ['./crm-leads-page.component.scss']
})
export class CrmLeadsPageComponent implements OnInit, OnDestroy {
  orgId = this.crm.getOrgIdFromToken();
  leads: CrmLead[] = [];
  filteredLeads: CrmLead[] = []; // ✅ Tableau filtré pour l'affichage
  accounts: CrmAccount[] = [];
  users: CrmUser[] = [];
  
  loading = true;
  search = '';
  filter = 'ALL';
  ownerFilter: number | null = null; // ✅ Filtre Owner
  
  showForm = false;
  saving = false;
  form = emptyLead();
  error = '';
  
  sources = Object.entries(LEAD_SOURCE_LABELS);
  statusLabels = LEAD_STATUS_LABELS;
  statusOptions = Object.entries(LEAD_STATUS_LABELS)
    .filter(([value]) => value !== 'CONVERTED')
    .map(([value, item]) => ({ value: value as CrmLeadStatus, label: item.label }));

  // Business card scanner (only used inside the Create Lead form)
  scannerOpen = false;
  scannedCard: ParsedBusinessCard | null = null;
  scanLowQuality = false;
  firstName = '';
  lastName = '';
  cardAccount: CrmCardAccountDraft = emptyCardAccount();
  cardAccountState: CardAccountState = 'idle';
  accountCandidates: CrmAccountCandidate[] = [];
  duplicateLeads: CrmDuplicateLead[] = [];
  private matchRequest = 0;

  constructor(
    private crm: CrmService,
    private router: Router,
    public permissions: CrmPermissionsService,
    public i18n: CrmI18nService,
    public countries: CrmCountryService,
    private ocr: BusinessCardOcrService
  ) {}

  ngOnInit(): void {
    forkJoin({
      accounts: this.crm.getAccounts(this.orgId),
      users: this.crm.getCrmUsers(this.orgId)
    }).subscribe(v => {
      this.accounts = v.accounts;
      this.users = v.users;
    });
    this.load();
  }

  load(): void {
    this.loading = true;
    this.crm.getLeads(this.orgId, this.search, this.filter === 'ALL' ? undefined : this.filter).subscribe({
      next: v => {
        this.leads = v;
        this.applyOwnerFilter(); // ✅ Appliquer le filtre owner sur les résultats reçus
        this.loading = false;
      },
      error: e => {
        this.error = this.i18n.error(e, 'leads.error.load');
        this.loading = false;
      }
    });
  }

  // ✅ Méthode pour filtrer localement par owner
  applyOwnerFilter(): void {
    if (!this.ownerFilter) {
      this.filteredLeads = this.leads;
    } else {
      this.filteredLeads = this.leads.filter(lead => lead.ownerId === this.ownerFilter);
    }
  }

  setFilter(v: string): void {
    this.filter = v;
    this.load(); // Recharge depuis le backend pour le statut
  }

  openNew(): void {
    this.form = emptyLead();
    this.resetScan();
    this.showForm = true;
    this.error = '';
  }

  closeForm(): void {
    this.showForm = false;
    this.resetScan();
    void this.ocr.release();
  }

  ngOnDestroy(): void {
    void this.ocr.release();
  }

  save(): void {
    if (this.saving) return; // a second tap while the first save is running
    if (this.scannedCard) {
      // Scanned card: save whatever was read; the server titles a nameless lead and leaves the account
      // empty when the company is unknown. At least one usable field is still needed.
      this.form.fullName = [this.firstName.trim(), this.lastName.trim()].filter(Boolean).join(' ');
      if (!this.hasUsableCardField()) {
        this.error = this.i18n.t('leads.scan.error.nothingUsable');
        return;
      }
    } else if (!this.form.fullName.trim() || !this.form.accountId) {
      this.error = this.i18n.t('leads.error.required');
      return;
    }
    this.error = '';
    this.saving = true;
    const email = (this.form.email || '').trim();
    if (!email) { this.submit(); return; }
    // Warn before creating a second lead with the same e-mail address.
    this.crm.matchBusinessCard(this.orgId, { email }).subscribe({
      next: result => {
        this.duplicateLeads = result.duplicateLeads;
        if (result.duplicateLeads.length && !window.confirm(this.i18n.t('leads.scan.duplicate.confirm',
            { email, names: this.duplicateNames() }))) {
          this.saving = false;
          return;
        }
        this.submit();
      },
      error: () => this.submit()
    });
  }

  private submit(): void {
    const done = (lead: CrmLead) => {
      this.saving = false;
      this.closeForm();
      const incomplete = !lead.accountId || !lead.email || !(lead.phone || lead.mobile);
      this.router.navigate(['/crm/leads', lead.id], { state: { leadCreated: incomplete ? 'incomplete' : 'complete' } });
    };
    const failed = (e: unknown) => {
      this.error = this.i18n.error(e, 'leads.error.save');
      this.saving = false;
    };
    if (!this.scannedCard) {
      this.crm.createLead(this.orgId, this.form).subscribe({ next: v => done(v), error: failed });
      return;
    }
    const account: CrmCardAccountDraft | null = this.form.accountId ? null
      : { ...this.cardAccount, name: this.cardAccount.name.trim() };
    this.crm.createLeadFromBusinessCard(this.orgId, this.form, account).subscribe({
      next: result => done(result.lead),
      error: e => {
        failed(e);
        // e.g. an account was created meanwhile, or several now match: show the choices again.
        this.detectAccount();
      }
    });
  }

  // ---------------------------------------------------------------- business card

  toggleScanner(): void {
    this.scannerOpen = !this.scannerOpen;
  }

  onCardScanned(scan: BusinessCardScan): void {
    const card = scan.card;
    this.scannedCard = card;
    this.scanLowQuality = scan.lowQuality;
    // Only fields found on the card replace what is in the form; nothing is guessed.
    this.firstName = card.firstName || this.firstName || (this.form.fullName && !card.lastName ? this.form.fullName : '');
    this.lastName = card.lastName || this.lastName;
    const fill = (key: 'jobTitle' | 'email' | 'phone' | 'mobile', value: string) => { if (value) this.form[key] = value; };
    fill('jobTitle', card.jobTitle);
    fill('email', card.email);
    fill('phone', card.phone);
    fill('mobile', card.mobile);
    this.cardAccount = {
      name: card.company || this.cardAccount.name,
      website: card.website || this.cardAccount.website,
      address: card.address || this.cardAccount.address,
      postalCode: card.postalCode || this.cardAccount.postalCode,
      city: card.city || this.cardAccount.city,
      country: card.country ? this.countries.displayName(card.country) : this.cardAccount.country
    };
    this.form.accountId = null;
    this.detectAccount();
  }

  /** Looks for existing accounts matching the company name, website or business e-mail domain. */
  detectAccount(): void {
    if (!this.scannedCard) return;
    const query = { company: this.cardAccount.name, website: this.cardAccount.website, email: this.form.email || '' };
    if (!query.company.trim() && !query.website.trim() && !query.email.trim()) {
      this.cardAccountState = 'idle';
      this.accountCandidates = [];
      return;
    }
    const request = ++this.matchRequest;
    this.cardAccountState = 'searching';
    this.crm.matchBusinessCard(this.orgId, query).subscribe({
      next: result => {
        if (request !== this.matchRequest) return;
        this.accountCandidates = result.accounts;
        this.duplicateLeads = result.duplicateLeads;
        const exact = result.accounts.filter(c => c.matchType === 'EXACT');
        if (exact.length === 1 && result.accounts.length === 1) {
          this.selectCandidate(exact[0]);
          this.cardAccountState = 'found';
        } else if (result.accounts.length) {
          // several possibilities: preselect only an unambiguous exact match, the user confirms or changes it
          if (exact.length === 1) this.selectCandidate(exact[0]);
          this.cardAccountState = 'multiple';
        } else {
          this.form.accountId = null;
          this.cardAccountState = 'new';
        }
      },
      error: () => {
        if (request !== this.matchRequest) return;
        this.accountCandidates = [];
        this.cardAccountState = 'error';
      }
    });
  }

  selectCandidate(candidate: CrmAccountCandidate | null): void {
    if (candidate && !this.accounts.some(a => a.id === candidate.id)) {
      // keep the dropdown consistent if the account list was loaded before the account existed
      this.accounts = [...this.accounts, { ...emptyAccountRow(), id: candidate.id, name: candidate.name }];
    }
    this.form.accountId = candidate ? candidate.id : null;
  }

  /** True when the lead will be saved with a new account built from the card. */
  needsNewAccount(): boolean {
    return !!this.scannedCard && !this.form.accountId;
  }

  /** Name, company, e-mail, phone or website: enough to find the contact again. */
  hasUsableCardField(): boolean {
    return [this.form.fullName, this.form.email, this.form.phone, this.form.mobile, this.cardAccount.name, this.cardAccount.website]
      .some(value => !!value && !!value.trim()) || !!this.form.accountId;
  }

  selectedAccountName(): string {
    return this.accounts.find(a => a.id === this.form.accountId)?.name || '';
  }

  duplicateNames(): string {
    return this.duplicateLeads.map(l => l.accountName ? `${l.fullName} (${l.accountName})` : l.fullName).join(', ');
  }

  private resetScan(): void {
    this.scannerOpen = false;
    this.scannedCard = null;
    this.scanLowQuality = false;
    this.firstName = '';
    this.lastName = '';
    this.cardAccount = emptyCardAccount();
    this.cardAccountState = 'idle';
    this.accountCandidates = [];
    this.duplicateLeads = [];
    this.matchRequest++;
  }

  update(lead: CrmLead): void {
    this.error = '';
    this.crm.updateLead(this.orgId, lead.id!, lead).subscribe({
      next: value => {
        Object.assign(lead, value);
        this.applyOwnerFilter(); // ✅ Mettre à jour l'affichage filtré
      },
      error: e => {
        this.error = this.i18n.error(e, 'leads.error.update');
        this.load();
      }
    });
  }

  delete(event: Event, lead: CrmLead): void {
    event.stopPropagation();
    const msg = this.i18n.t('leads.confirm.delete', { name: lead.fullName });
    if (!window.confirm(msg)) return;
    
    this.crm.deleteLead(this.orgId, lead.id!).subscribe({
      next: () => {
        this.leads = this.leads.filter(item => item.id !== lead.id);
        this.applyOwnerFilter(); // ✅ Mettre à jour l'affichage filtré
      },
      error: e => this.error = this.i18n.error(e, 'leads.error.delete')
    });
  }

  open(v: CrmLead): void {
    this.router.navigate(['/crm/leads', v.id]);
  }

  statusClass(v: CrmLeadStatus): string {
    return v === 'CONVERTED' ? 'success' : v === 'CONTACTED' ? 'info' : v === 'CONTACT_IN_FUTURE' ? 'warning' : '';
  }
}
function emptyCardAccount(): CrmCardAccountDraft {
  return { name: '', website: '', address: '', postalCode: '', city: '', country: '' };
}

function emptyAccountRow(): CrmAccount {
  return {
    id: null, name: '', industry: null, industryId: null, country: null, city: null, address: null, phone: null,
    website: null, employees: null, annualRevenue: null, currency: 'EUR', ownerId: null, ownerName: null, notes: null,
    leadCount: 0, opportunityCount: 0, pipelineValue: 0, createdAt: null, updatedAt: null
  };
}
