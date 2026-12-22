import { Component, HostListener, OnDestroy } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { filter, Subscription } from 'rxjs';
import { forkJoin } from 'rxjs';
import { AuthService } from 'src/app/core/auth/auth.service';
import { CrmPermissionsService } from '../../services/crm-permissions.service';
import { CrmI18nService } from '../../services/crm-i18n.service';
import { CrmAccount } from '../../models/crm-account.model';
import { CrmLead } from '../../models/crm-lead.model';
import { CrmOpportunity } from '../../models/crm-opportunity.model';
import { CrmService } from '../../services/crm.service';

interface CrmSearchResults {
  accounts: CrmAccount[];
  leads: CrmLead[];
  opportunities: CrmOpportunity[];
}

@Component({ selector: 'app-crm-layout', templateUrl: './crm-layout.component.html', styleUrls: ['./crm-layout.component.scss'] })
export class CrmLayoutComponent implements OnDestroy {
readonly mainItems = [
  { label: 'Dashboard', icon: 'dashboard', route: '/crm/dashboard', key: 'nav.dashboard' },
  { label: 'Accounts', icon: 'business_center', route: '/crm/accounts', key: 'nav.accounts' },
  { label: 'Leads', icon: 'person', route: '/crm/leads', key: 'nav.leads' },
  { label: 'Opportunities', icon: 'letter-O', route: '/crm/opportunities', key: 'nav.opportunities' },
  
];
  readonly insightItems = [
    { label: 'Reports', icon: 'description', route: '/crm/reports', key: 'nav.reports' },
    { label: 'Analytics', icon: 'analytics', route: '/crm/analytics', key: 'nav.analytics' }
  ];
  readonly configItems = [
  { label: 'Settings', icon: 'settings', route: '/crm/settings', key: 'nav.settings' },
  { label: 'Archived Opportunities', icon: 'archive', route: '/crm/opportunities/archived', key: 'nav.archivedOpportunities' }
];
  query = '';
  searching = false;
  showResults = false;
  results: CrmSearchResults = { accounts: [], leads: [], opportunities: [] };
  /** Phones and tablets: the sidebar is a drawer and the search opens over the header. */
  navOpen = false;
  searchOpen = false;
  private readonly navigation: Subscription;

  constructor(
    private router: Router,
    private crm: CrmService,
    public auth: AuthService,
    public permissions: CrmPermissionsService,
    public i18n: CrmI18nService
  ) {
    this.navigation = this.router.events.pipe(filter(event => event instanceof NavigationEnd))
      .subscribe(() => { this.navOpen = false; this.searchOpen = false; });
  }

  ngOnDestroy(): void {
    this.navigation.unsubscribe();
  }

  @HostListener('document:keydown.escape')
  closeOverlays(): void {
    this.navOpen = false;
    this.searchOpen = false;
  }

  get organisation(): string { return this.auth.getOrganisationName() || this.i18n.t('layout.organisation'); }

  search(value: string): void {
    const query = value.trim();
    this.query = value;
    if (query.length < 2) {
      this.searching = false;
      this.showResults = false;
      this.results = { accounts: [], leads: [], opportunities: [] };
      return;
    }

    const orgId = this.crm.getOrgIdFromToken();
    this.searching = true;
    this.showResults = true;
    forkJoin({
      accounts: this.crm.getAccounts(orgId, query),
      leads: this.crm.getLeads(orgId, query),
      opportunities: this.crm.getOpportunities(orgId)
    }).subscribe({
      next: results => {
        if (this.query.trim() !== query) return;
        const needle = query.toLowerCase();
        this.results = {
          accounts: results.accounts.slice(0, 4),
          leads: results.leads.slice(0, 4),
          opportunities: results.opportunities.filter(item =>
            item.name.toLowerCase().includes(needle) || (item.accountName || '').toLowerCase().includes(needle)
          ).slice(0, 4)
        };
        this.searching = false;
      },
      error: () => {
        if (this.query.trim() === query) {
          this.results = { accounts: [], leads: [], opportunities: [] };
          this.searching = false;
        }
      }
    });
  }

  openResult(route: (string | number | null)[]): void {
    this.showResults = false;
    this.query = '';
    this.router.navigate(route);
  }
get isSalesManagerLead(): boolean {
  const roles = this.auth.getRoles();
  return roles.includes('SALES_MANAGER_LEAD');
}
  closeResults(): void { window.setTimeout(() => this.showResults = false, 150); }
  get hasResults(): boolean { return this.results.accounts.length + this.results.leads.length + this.results.opportunities.length > 0; }
}
