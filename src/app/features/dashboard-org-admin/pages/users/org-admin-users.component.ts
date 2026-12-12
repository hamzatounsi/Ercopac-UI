import { Component, HostListener, OnDestroy, OnInit } from '@angular/core';
import { FormBuilder, FormControl, Validators } from '@angular/forms';
import { debounceTime, distinctUntilChanged, finalize, forkJoin, Subject, takeUntil } from 'rxjs';
import { AuthService } from 'src/app/core/auth/auth.service';
import {
  OrganisationDepartment,
  OrganisationOption,
  OrganisationRole,
  OrganisationRoleSummary,
  OrganisationResourceType,
  OrganisationUser,
  SaveOrganisationUser
} from '../../models/org-admin.models';
import { OrgAdminService } from '../../services/org-admin.service';
import { AdminToastService } from '../../shared/admin-toast.service';
import { I18nService } from 'src/app/core/i18n/i18n.service';

@Component({ selector: 'app-org-admin-users', templateUrl: './org-admin-users.component.html', styleUrls: ['./org-admin-users.component.scss'] })
export class OrgAdminUsersComponent implements OnInit, OnDestroy {
  users: OrganisationUser[] = [];
  departments: OrganisationDepartment[] = [];
  resourceTypes: OrganisationResourceType[] = [];
  roles: OrganisationRoleSummary[] = [];
  organisations: OrganisationOption[] = [];
  loading = true;
  loadingUsers = false;
  saving = false;
    showPassword = false;
   pendingDeleteUser: OrganisationUser | null = null;
  errorMessage = '';
  formError = '';
  drawerOpen = false;
  editingUser: OrganisationUser | null = null;
  pendingStatusUser: OrganisationUser | null = null;
  page = 0;
  size = 20;
  totalElements = 0;
  totalPages = 0;
  sort = 'fullName';
  direction: 'asc' | 'desc' = 'asc';
  readonly currentUserId: number | null;
  readonly currentOrganisationId: number | null;
  private readonly destroy$ = new Subject<void>();

  readonly searchControl = new FormControl('', { nonNullable: true });
  readonly filterForm = this.fb.group({
    role: this.fb.nonNullable.control(''),
    departmentId: this.fb.control<number | null>(null),
    status: this.fb.nonNullable.control('')
  });
  readonly userForm = this.fb.group({
    fullName: this.fb.nonNullable.control('', [Validators.required, Validators.maxLength(150)]),
    email: this.fb.nonNullable.control('', [Validators.required, Validators.email, Validators.maxLength(180)]),
    password: this.fb.nonNullable.control(''),
    roles: this.fb.nonNullable.control<OrganisationRole[]>(['EMPLOYEE'], Validators.required),
    departmentId: this.fb.control<number | null>(null),
    resourceTypeId: this.fb.control<number | null>(null),
    employeeCode: this.fb.nonNullable.control('', Validators.maxLength(40)),
    jobTitle: this.fb.nonNullable.control('', Validators.maxLength(80)),
    active: this.fb.nonNullable.control(true),
    organisationId: this.fb.control<number | null>(null, Validators.required)
  });

  constructor(
    private readonly fb: FormBuilder,
    private readonly service: OrgAdminService,
    private readonly toast: AdminToastService,
    authService: AuthService,
    private readonly i18n: I18nService
  ) { this.currentUserId = authService.getCurrentUserId(); this.currentOrganisationId = authService.getOrganisationId(); }
 requestDelete(user: OrganisationUser): void { 
    this.pendingDeleteUser = user; 
  }

    // ✅ NOUVELLE MÉTHODE : Confirmer et exécuter la suppression
  confirmDelete(): void {
    const user = this.pendingDeleteUser; 
    if (!user || this.saving) return;
    
    this.saving = true;
    this.service.deleteUser(user.id).pipe(finalize(() => this.saving = false)).subscribe({
      next: () => { 
        this.toast.show(this.i18n.t('orgAdmin.users.userAccountDeactivatedSuccessfully')); 
        this.pendingDeleteUser = null; 
        // ✅ FORCER LE RAFRAÎCHISSEMENT DE LA LISTE
        this.loadUsers(); 
      },
      error: error => { 
        this.pendingDeleteUser = null; 
        this.toast.show(this.i18n.error(error, 'orgAdmin.users.deleteUserAccount'), 'error'); 
      }
    });
  }
  ngOnInit(): void {
    this.searchControl.valueChanges.pipe(debounceTime(300), distinctUntilChanged(), takeUntil(this.destroy$)).subscribe(() => { this.page = 0; this.loadUsers(); });
    this.filterForm.valueChanges.pipe(debounceTime(50), takeUntil(this.destroy$)).subscribe(() => { this.page = 0; this.loadUsers(); });
    this.userForm.controls.roles.valueChanges.pipe(takeUntil(this.destroy$)).subscribe(() => this.updateResourceProfileValidators());
    
    // ✅ DÉFINIR LE FILTRE "ACTIVE" PAR DÉFAUT
    this.filterForm.patchValue({ status: 'active' });
    
    this.loadMetadata();
  }

  ngOnDestroy(): void { this.destroy$.next(); this.destroy$.complete(); }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.pendingStatusUser) this.pendingStatusUser = null;
    else if (this.drawerOpen && !this.saving) this.closeDrawer();
  }

  loadMetadata(): void {
    this.loading = true; this.errorMessage = '';
    forkJoin({ departments: this.service.getDepartments(), resourceTypes: this.service.getResourceTypes(), roles: this.service.getRoles(), organisations: this.service.getOrganisations() })
      .pipe(finalize(() => this.loading = false)).subscribe({
        next: result => { this.departments = result.departments; this.resourceTypes = result.resourceTypes; this.roles = result.roles; this.organisations = result.organisations; this.loadUsers(); },
        error: error => this.errorMessage = this.i18n.error(error, 'orgAdmin.users.loadUserAdministrationData')
      });
  }

  loadUsers(): void {
    if (this.loadingUsers) return;
    const filters = this.filterForm.getRawValue();
    this.loadingUsers = true; this.errorMessage = '';
    this.service.getUsers({
      search: this.searchControl.value,
      role: filters.role || undefined,
      departmentId: filters.departmentId,
      active: filters.status === '' ? null : filters.status === 'active',
      page: this.page, size: this.size, sort: this.sort, direction: this.direction
    }).pipe(finalize(() => this.loadingUsers = false)).subscribe({
      next: response => { this.users = response.content; this.page = response.page; this.totalElements = response.totalElements; this.totalPages = response.totalPages; },
      error: error => this.errorMessage = this.i18n.error(error, 'orgAdmin.users.loadOrganisationUsers')
    });
  }

  openCreate(): void {
    this.editingUser = null; this.formError = ''; this.drawerOpen = true;
    this.userForm.reset({ fullName: '', email: '', password: '', roles: ['EMPLOYEE'], departmentId: null, resourceTypeId: null, employeeCode: '', jobTitle: '', active: true, organisationId: this.currentOrganisationId });
    this.updateResourceProfileValidators();
    this.userForm.controls.password.setValidators([Validators.required, Validators.minLength(8), Validators.maxLength(128)]);
    this.userForm.controls.password.updateValueAndValidity();
  }

openEdit(user: OrganisationUser): void {
  const roles =
    Array.isArray(user.roles) && user.roles.length
      ? user.roles
      : user.role
        ? [user.role]
        : [];
  this.editingUser = user; 
  this.formError = ''; 
  this.drawerOpen = true;
  this.showPassword = false; // ✅ Réinitialiser l'affichage du mot de passe
  
  this.userForm.reset({ 
    fullName: user.fullName, 
    email: user.email, 
    password: '', // ✅ Mot de passe vide par défaut en édition
    roles, 
    departmentId: user.departmentId, 
    resourceTypeId: user.resourceTypeId, 
    employeeCode: user.employeeCode || '', 
    jobTitle: user.jobTitle || '', 
    active: user.active,
    organisationId: user.organisationId ?? this.currentOrganisationId
  });
  
  this.updateResourceProfileValidators();
  this.userForm.controls.password.clearValidators(); 
  this.userForm.controls.password.updateValueAndValidity();
}

  closeDrawer(): void { if (!this.saving) { this.drawerOpen = false; this.editingUser = null; this.formError = ''; } }
saveUser(): void {
  if (this.userForm.invalid || this.saving) { 
    this.userForm.markAllAsTouched(); 
    return; 
  }
  
  const value = this.userForm.getRawValue();
  const payload: SaveOrganisationUser = {
    fullName: value.fullName.trim(), 
    email: value.email.trim(), 
    roles: value.roles,
    departmentId: value.departmentId, 
    resourceTypeId: value.resourceTypeId, 
    employeeCode: value.employeeCode.trim() || null,
    jobTitle: value.jobTitle.trim() || null, 
    active: value.active,
    organisationId: value.organisationId
  };
  
  // ✅ Ajouter le mot de passe uniquement s'il est renseigné
  if (value.password && value.password.trim()) {
    payload.password = value.password.trim();
  }
  
  this.saving = true; 
  this.formError = '';
  
  const request = this.editingUser
    ? this.service.updateUser(this.editingUser.id, payload)
    : this.service.createUser({ ...payload, password: value.password });
    
  request.pipe(finalize(() => this.saving = false)).subscribe({
    next: () => {
      this.toast.show(this.editingUser ? this.i18n.t('orgAdmin.users.userAccountUpdated') : this.i18n.t('orgAdmin.users.userAccountCreated'));
      this.drawerOpen = false;
      this.editingUser = null;
      this.showPassword = false; // ✅ Réinitialiser
      this.loadUsers();
    },
    error: error => this.formError = this.i18n.error(error, 'orgAdmin.users.saveUserAccount')
  });
}

  requestStatusChange(user: OrganisationUser): void { this.pendingStatusUser = user; }
  confirmStatusChange(): void {
    const user = this.pendingStatusUser; if (!user || this.saving) return;
    this.saving = true;
    this.service.updateUserStatus(user.id, !user.active).pipe(finalize(() => this.saving = false)).subscribe({
      next: () => { this.toast.show(user.active ? this.i18n.t('orgAdmin.users.userAccountDeactivated') : this.i18n.t('orgAdmin.users.userAccountActivated')); this.pendingStatusUser = null; this.loadUsers(); },
      error: error => { this.pendingStatusUser = null; this.toast.show(this.i18n.error(error, 'orgAdmin.users.updateAccountStatus'), 'error'); }
    });
  }

  setSort(sort: string): void { if (this.sort === sort) this.direction = this.direction === 'asc' ? 'desc' : 'asc'; else { this.sort = sort; this.direction = 'asc'; } this.page = 0; this.loadUsers(); }
  previousPage(): void { if (this.page > 0) { this.page--; this.loadUsers(); } }
  nextPage(): void { if (this.page + 1 < this.totalPages) { this.page++; this.loadUsers(); } }
  trackUser(_index: number, user: OrganisationUser): number { return user.id; }
  roleLabel(role: OrganisationRole): string {
    const key = `roles.${role}`;
    const label = this.i18n.t(key);
    return label !== key ? label : this.roles.find(item => item.role === role)?.label || role.replace(/_/g, ' ');
  }
  toggleRole(role: OrganisationRole, checked: boolean): void {
    const selected = new Set(this.userForm.controls.roles.value);
    checked ? selected.add(role) : selected.delete(role);
    this.userForm.controls.roles.setValue([...selected]);
    this.userForm.controls.roles.markAsTouched();
  }
  hasSelectedRole(role: OrganisationRole): boolean { return this.userForm.controls.roles.value.includes(role); }
  /** Client accounts are customer users (Customer Users page); CLIENT stays only on legacy accounts that already have it. */
  get assignableRoles(): OrganisationRoleSummary[] {
    const legacyClient = !!this.editingUser && (this.editingUser.roles ?? [this.editingUser.role]).includes('CLIENT');
    return this.roles.filter(role => role.role !== 'CLIENT' || legacyClient);
  }
  requiresResourceProfile(roles: OrganisationRole[]): boolean {
    return roles.some(role => ['PROJECT_MANAGER', 'PROJECT_MANAGER_LEAD', 'DEPARTMENT_MANAGER', 'EMPLOYEE'].includes(role));
  }
  private updateResourceProfileValidators(): void {
    const required = this.requiresResourceProfile(this.userForm.controls.roles.value);
    const controls = [this.userForm.controls.departmentId, this.userForm.controls.resourceTypeId];
    controls.forEach(control => {
      control.setValidators(required ? [Validators.required] : []);
      if (!required) control.setValue(null, { emitEvent: false });
      control.updateValueAndValidity({ emitEvent: false });
    });
  }
}
