import { CrmLead } from './crm-lead.model';

/** EXACT: same normalised company name or same business web domain. SIMILAR: one name contains the other. */
export type CrmAccountMatchType = 'EXACT' | 'SIMILAR';

export interface CrmAccountCandidate {
  id: number;
  name: string;
  website: string | null;
  city: string | null;
  country: string | null;
  matchType: CrmAccountMatchType;
  nameMatch: boolean;
  domainMatch: boolean;
}

export interface CrmDuplicateLead {
  id: number;
  fullName: string;
  accountName: string | null;
}

export interface CrmBusinessCardMatch {
  accounts: CrmAccountCandidate[];
  duplicateLeads: CrmDuplicateLead[];
}

/** Company details read from the card, used only when no existing account is selected. */
export interface CrmCardAccountDraft {
  name: string;
  website: string;
  address: string;
  postalCode: string;
  city: string;
  country: string;
}

export interface CrmBusinessCardSaveResult {
  lead: CrmLead;
  accountId: number | null;
  accountName: string | null;
  accountCreated: boolean;
  /** The same card was just saved (repeated submission): this is the lead already created. */
  alreadyCreated: boolean;
}
