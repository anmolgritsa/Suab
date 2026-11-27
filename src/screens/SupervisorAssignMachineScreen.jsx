/**
 * SupervisorAssignMachineScreen.jsx — "Assign Machine" (supervisor workflow).
 *
 * Opened from the Supervisor dashboard's "Assign Machine" action card
 * (App.jsx routes Employee ID 9977 here). The supervisor picks a worker and
 * a machine, then fills the job — either from a built-in preset ("Preset
 * jobs" dropdown, data/jobPresets.js) or by hand — previews the assignment
 * and confirms it.
 *
 * Layout, top to bottom:
 *   1. top bar      SUAB company logo + language dropdown
 *   2. back chip    round back button → the supervisor dashboard
 *   3. title        "Assign Machine" + one-line hint
 *   4. presets      "Preset Jobs" dropdown — six built-in job templates;
 *                   selecting one auto-fills every field below (title,
 *                   machine, product, materials, finished product with
 *                   dimensions) and everything stays editable afterwards
 *   5. employees    compact roster — avatar, name, ID and a status badge
 *                   (green "Assigned · M-xx" / amber "Not Assigned");
 *                   tapping a row selects the worker
 *   6. machine      Machine 01–04 dropdown, color-coded by status
 *                   (Available / Assigned / Maintenance) — the first
 *                   available machine is auto-suggested; a worker who is
 *                   already assigned gets the reassign note
 *   7. job details  title, description, product type, target quantity,
 *                   rate per unit (optional), due date (date picker) and
 *                   the supervisor ID (optional, prefilled with the
 *                   signed-in supervisor)
 *   8. materials    raw-materials repeater — material, grade,
 *                   specification, quantity + unit; rows can be added and
 *                   removed
 *   9. products     finished-products repeater — product name, grade,
 *                   target quantity + unit, each with a nested dimensions
 *                   list (dimension, value, unit) that can be added and
 *                   removed
 *  10. priority     Normal / High / Urgent color-coded chips
 *  11. preview      summary card (job, employee, machine, materials,
 *                   products, priority) with Confirm / Back
 *  12. history      recent assignments (demo seeds + new ones)
 *  13. bottom nav   the shared SupervisorBottomNav — Home is active,
 *                   Reports opens the reports screen, Alerts opens the
 *                   alerts screen
 *
 * Submission: the form is validated first (required fields are marked
 * inline), then POSTed through the assignments API client
 * (utils/assignmentsApi.js createAssignment) with the same Supabase session
 * the login and map gate use. On success the assignment is also written to
 * the local store (data/assignments.js) so the labour home's assigned-job
 * banner and the history section keep working, the machine's status flips
 * to 'assigned' (freeing the worker's previous machine on a reassign), and
 * the form resets. An API failure shows the error toast and keeps the form
 * intact for a retry.
 *
 * Props:
 *  - onBack()         return to the Supervisor dashboard
 *  - onOpenReports()  open the "Reports" screen (App.jsx routes to
 *                     'supervisor-reports')
 *  - onOpenAlerts()   open the "Emergency Alerts" screen (App.jsx routes
 *                     to 'supervisor-alerts')
 */

import { useState } from 'react';
import BrandLogo from '../components/BrandLogo.jsx';
import LanguageDropdown from '../components/LanguageDropdown.jsx';
import PrimaryButton from '../components/PrimaryButton.jsx';
import SupervisorBottomNav from '../components/SupervisorBottomNav.jsx';
import Toast from '../components/Toast.jsx';
import { useI18n } from '../i18n.jsx';
import { getSession, todayKey } from '../utils/storage.js';
import { JOB_PRESETS } from '../data/jobPresets.js';
import {
  ASSIGNMENT_MATERIALS,
  EMPLOYEE_ROSTER,
  MACHINE_LIST,
  PRIORITY_OPTIONS,
  getAssignments,
  getEmployeeAssignment,
  getMachineStatuses,
  saveAssignment,
  setMachineStatus,
} from '../data/assignments.js';
import { createAssignment } from '../utils/assignmentsApi.js';
import {
  ArrowLeftIcon,
  ChevronDownIcon,
  ClipboardIcon,
  CogIcon,
  PackageIcon,
  XIcon,
} from '../components/icons.jsx';

/* Unit dropdown options — the app's "predefined options, no typing"
   convention for enumerated fields. */
const MATERIAL_UNITS = ['kg', 't', 'm', 'pcs', 'l'];
const PRODUCT_UNITS = ['pcs', 'kg', 't', 'm'];
const DIMENSION_UNITS = ['mm', 'cm', 'm', 'in'];

/* Blank rows for the two repeaters (and a dimension row). */
const emptyMaterial = () => ({
  materialName: ASSIGNMENT_MATERIALS[0],
  grade: '',
  specification: '',
  quantity: '',
  quantityUnit: MATERIAL_UNITS[0],
});
const emptyDimension = () => ({ dimensionName: '', dimensionValue: '', unit: DIMENSION_UNITS[0] });
const emptyProduct = () => ({
  productName: '',
  grade: '',
  quantityTarget: '',
  quantityUnit: PRODUCT_UNITS[0],
  dimensions: [emptyDimension()],
});

export default function SupervisorAssignMachineScreen({ onBack, onOpenReports, onOpenAlerts }) {
  /* ### state */
  const { t } = useI18n();
  const [toast, setToast] = useState(null);

  // The shared store, read once per mount (screens remount on navigation,
  // so a fresh read is always current — the same pattern the labour
  // screens use with utils/storage.js).
  const [assignments, setAssignments] = useState(getAssignments);
  const [machineStatuses, setMachineStatuses] = useState(getMachineStatuses);

  // The form: preset → worker → machine → job details → raw materials →
  // finished products → priority.
  const [presetId, setPresetId] = useState('');
  const [selectedEmployeeId, setSelectedEmployeeId] = useState(null);
  const [machineId, setMachineId] = useState('');
  const [form, setForm] = useState({
    title: '',
    description: '',
    productType: '',
    quantityTarget: '',
    ratePerUnit: '',
    dueDate: '',
    supervisor: getSession()?.employeeId ?? '',
  });
  const [rawMaterials, setRawMaterials] = useState([emptyMaterial()]);
  const [finishedProducts, setFinishedProducts] = useState([emptyProduct()]);
  const [priority, setPriority] = useState('normal');
  const [errors, setErrors] = useState({});
  const [previewing, setPreviewing] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  /* ### helpers */
  // Replace {placeholders} in a translated string (same helper as the
  // dashboard screen).
  function fill(text, vars) {
    return Object.entries(vars).reduce(
      (out, [key, value]) => out.replaceAll(`{${key}}`, String(value)),
      text,
    );
  }

  // Two-letter initials for an employee's avatar circle.
  function initials(name) {
    return name
      .split(' ')
      .map((part) => part[0] ?? '')
      .join('')
      .slice(0, 2)
      .toUpperCase();
  }

  // Translated machine-status label ('available' | 'assigned' | 'maintenance').
  function statusLabel(status) {
    return status === 'assigned'
      ? t('supAssignStAssigned')
      : status === 'maintenance'
        ? t('supAssignStMaintenance')
        : t('supAssignStAvailable');
  }

  // Today + N days as a local YYYY-MM-DD date string (the preset's due date).
  function dueDateIn(days) {
    const d = new Date();
    d.setDate(d.getDate() + days);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  // The roster with each worker's current assignment attached — the badge
  // ("Assigned · M-02") and the reassign note both read from it.
  const employeeRows = EMPLOYEE_ROSTER.map((employee) => ({
    ...employee,
    assignment: getEmployeeAssignment(employee.id, assignments),
  }));
  const selectedRow = employeeRows.find((row) => row.id === selectedEmployeeId) ?? null;
  const reassigning = Boolean(selectedRow?.assignment);

  /* ### preset */
  // Applying a preset fills every field — title, description, machine,
  // product type, quantities, rate, due date, raw materials and finished
  // products with their dimensions. Everything stays editable afterwards.
  // The preset's machine is only suggested when it exists in the pool and
  // is not under maintenance; otherwise the current selection is kept.
  function handleApplyPreset(id) {
    setPresetId(id);
    const preset = JOB_PRESETS.find((p) => p.id === id);
    if (!preset) return;
    const machine = MACHINE_LIST.find((m) => m.id === preset.machineNumber);
    if (machine && (machineStatuses[machine.id] ?? 'available') !== 'maintenance') {
      setMachineId(machine.id);
    }
    setForm((current) => ({
      ...current,
      title: preset.title,
      description: preset.description,
      productType: preset.productType,
      quantityTarget: String(preset.quantityTarget),
      ratePerUnit: preset.ratePerUnit == null ? '' : String(preset.ratePerUnit),
      dueDate: dueDateIn(preset.dueInDays ?? 0),
    }));
    setRawMaterials(preset.rawMaterials.map((m) => ({ ...m })));
    setFinishedProducts(
      preset.finishedProducts.map((p) => ({
        ...p,
        quantityTarget: String(p.quantityTarget),
        dimensions: p.dimensions.map((d) => ({ ...d })),
      })),
    );
    setErrors({});
  }

  /* ### employee selection */
  // Selecting a worker auto-suggests the first AVAILABLE machine — for a
  // reassignment the worker's current machine is skipped, so the suggestion
  // is always a new one. On a fresh form only: a preset's machine choice
  // (or a manual pick) is kept.
  function handleSelectEmployee(id) {
    setSelectedEmployeeId(id);
    const current = employeeRows.find((row) => row.id === id)?.assignment;
    if (!machineId) {
      const free = MACHINE_LIST.find(
        (m) =>
          (machineStatuses[m.id] ?? 'available') === 'available' &&
          m.id !== current?.machineId,
      );
      setMachineId(free?.id ?? '');
    }
    setPreviewing(false);
  }

  /* ### form fields */
  function handleFormChange(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
    setErrors((current) => {
      if (!(field in current)) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  }

  // Clearing a section's error as soon as any of its rows change — the
  // next Preview click re-validates everything anyway.
  function clearSectionError(section) {
    setErrors((current) => {
      if (!(section in current)) return current;
      const next = { ...current };
      delete next[section];
      return next;
    });
  }

  /* ### raw materials */
  function handleMaterialChange(index, field, value) {
    setRawMaterials((rows) =>
      rows.map((row, i) => (i === index ? { ...row, [field]: value } : row)),
    );
    clearSectionError('materials');
  }

  function addMaterial() {
    setRawMaterials((rows) => [...rows, emptyMaterial()]);
    clearSectionError('materials');
  }

  function removeMaterial(index) {
    setRawMaterials((rows) => rows.filter((_, i) => i !== index));
    clearSectionError('materials');
  }

  /* ### finished products + nested dimensions */
  function handleProductChange(index, field, value) {
    setFinishedProducts((rows) =>
      rows.map((row, i) => (i === index ? { ...row, [field]: value } : row)),
    );
    clearSectionError('products');
  }

  function addProduct() {
    setFinishedProducts((rows) => [...rows, emptyProduct()]);
    clearSectionError('products');
  }

  function removeProduct(index) {
    setFinishedProducts((rows) => rows.filter((_, i) => i !== index));
    clearSectionError('products');
  }

  function handleDimensionChange(productIndex, dimIndex, field, value) {
    setFinishedProducts((rows) =>
      rows.map((row, i) =>
        i === productIndex
          ? {
              ...row,
              dimensions: row.dimensions.map((d, j) =>
                j === dimIndex ? { ...d, [field]: value } : d,
              ),
            }
          : row,
      ),
    );
    clearSectionError('products');
  }

  function addDimension(productIndex) {
    setFinishedProducts((rows) =>
      rows.map((row, i) =>
        i === productIndex ? { ...row, dimensions: [...row.dimensions, emptyDimension()] } : row,
      ),
    );
    clearSectionError('products');
  }

  function removeDimension(productIndex, dimIndex) {
    setFinishedProducts((rows) =>
      rows.map((row, i) =>
        i === productIndex
          ? { ...row, dimensions: row.dimensions.filter((_, j) => j !== dimIndex) }
          : row,
      ),
    );
    clearSectionError('products');
  }

  /* ### validation */
  // Required: title, description, machine, product type, target quantity,
  // due date; every material row needs a name + quantity; every product row
  // a name + target quantity; a dimension row needs name AND value together
  // (fully empty rows are dropped at submit). rate_per_unit and supervisor
  // are optional.
  function validate() {
    const next = {};
    if (!form.title.trim()) next.title = t('supAssignErrTitle');
    if (!form.description.trim()) next.description = t('supAssignErrDesc');
    if (!form.productType.trim()) next.productType = t('supAssignErrProductType');
    if (!String(form.quantityTarget).trim() || Number(form.quantityTarget) <= 0)
      next.quantityTarget = t('supAssignErrQty');
    if (!form.dueDate) next.dueDate = t('supAssignErrDueDate');
    if (!machineId) next.machine = t('supAssignErrMachine');

    const materialErrors = rawMaterials.map((m) =>
      !m.materialName || !String(m.quantity).trim() || Number(m.quantity) <= 0
        ? t('supAssignErrMaterial')
        : null,
    );
    if (materialErrors.some(Boolean)) next.materials = materialErrors;

    const productErrors = finishedProducts.map((p) => {
      const partialDim = p.dimensions.some(
        (d) => Boolean(d.dimensionName.trim()) !== Boolean(d.dimensionValue.trim()),
      );
      return !p.productName.trim() ||
        !String(p.quantityTarget).trim() ||
        Number(p.quantityTarget) <= 0 ||
        partialDim
        ? t('supAssignErrProduct')
        : null;
    });
    if (productErrors.some(Boolean)) next.products = productErrors;
    return next;
  }

  /* ### payload */
  // The assignments API body — exactly the shape the edge function accepts.
  // Empty dimension rows are dropped; rate_per_unit and supervisor stay
  // null when left blank.
  function buildPayload() {
    return {
      title: form.title.trim(),
      description: form.description.trim(),
      machine_number: machineId,
      product_type: form.productType.trim(),
      quantity_target: Number(form.quantityTarget),
      rate_per_unit: String(form.ratePerUnit).trim() === '' ? null : Number(form.ratePerUnit),
      due_date: form.dueDate,
      status: 'assigned',
      supervisor: form.supervisor.trim() || null,
      raw_materials: rawMaterials.map((m) => ({
        material_name: m.materialName,
        grade: m.grade.trim(),
        specification: m.specification.trim(),
        quantity: Number(m.quantity),
        quantity_unit: m.quantityUnit,
      })),
      finished_products: finishedProducts.map((p) => ({
        product_name: p.productName.trim(),
        grade: p.grade.trim(),
        quantity_target: Number(p.quantityTarget),
        quantity_unit: p.quantityUnit,
        dimensions: p.dimensions
          .filter((d) => d.dimensionName.trim() && d.dimensionValue.trim())
          .map((d) => ({
            dimension_name: d.dimensionName.trim(),
            dimension_value: d.dimensionValue.trim(),
            unit: d.unit,
          })),
      })),
    };
  }

  /* ### preview + confirm */
  function handlePreview() {
    const problems = validate();
    setErrors(problems);
    if (Object.keys(problems).length === 0) setPreviewing(true);
  }

  async function handleConfirm() {
    const problems = validate();
    if (Object.keys(problems).length > 0) {
      setErrors(problems);
      setPreviewing(false);
      return;
    }
    setSubmitting(true);
    try {
      await createAssignment(buildPayload());
    } catch (error) {
      // The API failed (network / auth / server) — surface the message and
      // keep the form intact so the supervisor can retry.
      setToast(error.message || t('supAssignApiError'));
      setSubmitting(false);
      return;
    }
    setSubmitting(false);

    // Persist locally too: the labour home's assigned-job banner and the
    // history section read the same store (data/assignments.js).
    const employee = EMPLOYEE_ROSTER.find((e) => e.id === selectedEmployeeId);
    const previous = getEmployeeAssignment(selectedEmployeeId);
    const record = {
      id: `asg-${Date.now()}`,
      employeeId: selectedEmployeeId,
      employeeName: employee?.name ?? selectedEmployeeId,
      machineId,
      material: rawMaterials[0]?.materialName ?? '',
      output: { targetQuantity: Number(form.quantityTarget) },
      priority,
      assignedAt: new Date().toISOString(),
      dayKey: todayKey(),
    };
    saveAssignment(record);
    // A reassignment frees the worker's previous machine.
    if (previous && previous.machineId !== machineId) {
      setMachineStatus(previous.machineId, 'available');
    }
    setMachineStatus(machineId, 'assigned');
    // Re-read the store so the roster badges and history reflect the change.
    setAssignments(getAssignments());
    setMachineStatuses(getMachineStatuses());
    setToast(fill(t('supAssignSuccess'), { name: record.employeeName, machine: machineId }));
    // Reset the form for the next assignment.
    setPresetId('');
    setForm((current) => ({
      ...current,
      title: '',
      description: '',
      productType: '',
      quantityTarget: '',
      ratePerUnit: '',
      dueDate: '',
    }));
    setRawMaterials([emptyMaterial()]);
    setFinishedProducts([emptyProduct()]);
    setPriority('normal');
    setErrors({});
    setPreviewing(false);
  }

  /* ### render */
  return (
    <div className="home supa">
      <header className="home__topbar">
        <BrandLogo />
        <LanguageDropdown />
      </header>

      <button type="button" className="back-button home__back" aria-label={t('supAssignBack')} onClick={onBack}>
        <ArrowLeftIcon size={18} aria-hidden="true" />
        <span>{t('supAssignBack')}</span>
      </button>

      <h1 className="screen__title">{t('supAssignTitle')}</h1>
      <p className="screen__subtitle">{t('supAssignSub')}</p>

      <main className="supa__body">
        {!previewing ? (
          <>
            {/* 1. Preset jobs — selecting one auto-fills the whole form. */}
            <section>
              <label className="supa__label" htmlFor="supa-preset">
                {t('supAssignPreset')}
              </label>
              <div className="supa__select-wrap">
                <ClipboardIcon size={18} aria-hidden="true" />
                <select
                  id="supa-preset"
                  className="supa__select"
                  value={presetId}
                  onChange={(e) => handleApplyPreset(e.target.value)}
                >
                  <option value="">{t('supAssignPresetPlaceholder')}</option>
                  {JOB_PRESETS.map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {preset.label}
                    </option>
                  ))}
                </select>
                <ChevronDownIcon size={16} aria-hidden="true" />
              </div>
            </section>
            {/* 2. Employee roster — tap a row to select the worker. */}
            <section>
              <h2 className="supa__heading">{t('supAssignEmployee')}</h2>
              <div className="supa__list">
                {employeeRows.map((row) => (
                  <button
                    type="button"
                    key={row.id}
                    className={`supa__emp${selectedEmployeeId === row.id ? ' supa__emp--on' : ''}`}
                    onClick={() => handleSelectEmployee(row.id)}
                  >
                    <span className="supa__avatar" aria-hidden="true">
                      {initials(row.name)}
                    </span>
                    <span className="supa__emp-text">
                      <strong>{row.name}</strong>
                      <small>{row.id}</small>
                    </span>
                    <span
                      className={`supa__badge ${row.assignment ? 'supa__badge--on' : 'supa__badge--off'}`}
                    >
                      {row.assignment
                        ? fill(t('supAssignBadgeAssigned'), { machine: row.assignment.machineId })
                        : t('supAssignBadgeFree')}
                    </span>
                  </button>
                ))}
              </div>
            </section>
            {/* 3. Machine dropdown — color-coded by status; the first
                available machine is auto-suggested on employee selection. */}
            <section>
              <label className="supa__label" htmlFor="supa-machine">
                {t('allotMachineNo')}
              </label>
              <div className={`supa__select-wrap${errors.machine ? ' supa__select-wrap--error' : ''}`}>
                <CogIcon size={18} aria-hidden="true" />
                <select
                  id="supa-machine"
                  className="supa__select"
                  value={machineId}
                  onChange={(e) => {
                    setMachineId(e.target.value);
                    clearSectionError('machine');
                  }}
                >
                  <option value="">{t('supAssignMachineLabel')}</option>
                  {MACHINE_LIST.map((machine) => {
                    const status = machineStatuses[machine.id] ?? 'available';
                    return (
                      <option key={machine.id} value={machine.id}>
                        {machine.name} · {statusLabel(status)}
                      </option>
                    );
                  })}
                </select>
                <ChevronDownIcon size={16} aria-hidden="true" />
              </div>
              {errors.machine && <p className="supa__err">{errors.machine}</p>}
              {reassigning && (
                <p className="supa__note">
                  {fill(t('supAssignReassignNote'), {
                    machine: selectedRow.assignment.machineId,
                  })}
                </p>
              )}
            </section>
            {/* 4. Job details — title, description, product type, target
                quantity, rate (optional), due date, supervisor (optional). */}
            <section>
              <h2 className="supa__heading">{t('supAssignJobDetails')}</h2>
              <div className="supa__field">
                <label htmlFor="supa-title">{t('supAssignJobTitle')}</label>
                <input
                  id="supa-title"
                  value={form.title}
                  onChange={(e) => handleFormChange('title', e.target.value)}
                  className={errors.title ? 'supa__input--error' : undefined}
                />
                {errors.title && <p className="supa__err">{errors.title}</p>}
              </div>
              <div className="supa__field">
                <label htmlFor="supa-desc">{t('supAssignDescription')}</label>
                <textarea
                  id="supa-desc"
                  rows={3}
                  value={form.description}
                  onChange={(e) => handleFormChange('description', e.target.value)}
                  className={errors.description ? 'supa__input--error' : undefined}
                />
                {errors.description && <p className="supa__err">{errors.description}</p>}
              </div>
              <div className="supa__grid">
                <div className="supa__field">
                  <label htmlFor="supa-ptype">{t('supAssignProductType')}</label>
                  <input
                    id="supa-ptype"
                    value={form.productType}
                    onChange={(e) => handleFormChange('productType', e.target.value)}
                    className={errors.productType ? 'supa__input--error' : undefined}
                  />
                  {errors.productType && <p className="supa__err">{errors.productType}</p>}
                </div>
                <div className="supa__field">
                  <label htmlFor="supa-qty">{t('supAssignQtyTarget')}</label>
                  <input
                    id="supa-qty"
                    type="number"
                    min="1"
                    value={form.quantityTarget}
                    onChange={(e) => handleFormChange('quantityTarget', e.target.value)}
                    className={errors.quantityTarget ? 'supa__input--error' : undefined}
                  />
                  {errors.quantityTarget && <p className="supa__err">{errors.quantityTarget}</p>}
                </div>
                <div className="supa__field">
                  <label htmlFor="supa-rate">{t('supAssignRate')}</label>
                  <input
                    id="supa-rate"
                    type="number"
                    min="0"
                    step="0.5"
                    value={form.ratePerUnit}
                    onChange={(e) => handleFormChange('ratePerUnit', e.target.value)}
                  />
                </div>
                <div className="supa__field">
                  <label htmlFor="supa-due">{t('supAssignDueDate')}</label>
                  <input
                    id="supa-due"
                    type="date"
                    value={form.dueDate}
                    onChange={(e) => handleFormChange('dueDate', e.target.value)}
                    className={errors.dueDate ? 'supa__input--error' : undefined}
                  />
                  {errors.dueDate && <p className="supa__err">{errors.dueDate}</p>}
                </div>
                <div className="supa__field supa__field--wide">
                  <label htmlFor="supa-supervisor">{t('supAssignSupervisor')}</label>
                  <input
                    id="supa-supervisor"
                    value={form.supervisor}
                    onChange={(e) => handleFormChange('supervisor', e.target.value)}
                  />
                </div>
              </div>
            </section>
            {/* 5. Raw materials — repeatable rows, each matching the API's
                raw_materials[] entry. */}
            <section>
              <h2 className="supa__heading">{t('supAssignMaterials')}</h2>
              {rawMaterials.map((row, index) => (
                <div className="supa__card" key={index}>
                  <div className="supa__card-top">
                    <span className="supa__card-tag">
                      {t('supAssignMaterialName')} {index + 1}
                    </span>
                    {rawMaterials.length > 1 && (
                      <button type="button" className="supa__remove" onClick={() => removeMaterial(index)}>
                        <XIcon size={12} aria-hidden="true" />
                        {t('supAssignRemove')}
                      </button>
                    )}
                  </div>
                  <div className="supa__grid">
                    <div className="supa__field supa__field--wide">
                      <label htmlFor={`supa-mat-name-${index}`}>{t('supAssignMaterialName')}</label>
                      <div className="supa__select-wrap supa__select-wrap--tight">
                        <PackageIcon size={16} aria-hidden="true" />
                        <select
                          id={`supa-mat-name-${index}`}
                          className="supa__select"
                          value={row.materialName}
                          onChange={(e) => handleMaterialChange(index, 'materialName', e.target.value)}
                        >
                          {ASSIGNMENT_MATERIALS.map((option) => (
                            <option key={option} value={option}>
                              {option}
                            </option>
                          ))}
                        </select>
                        <ChevronDownIcon size={14} aria-hidden="true" />
                      </div>
                    </div>
                    <div className="supa__field">
                      <label htmlFor={`supa-mat-grade-${index}`}>{t('supAssignGrade')}</label>
                      <input
                        id={`supa-mat-grade-${index}`}
                        value={row.grade}
                        onChange={(e) => handleMaterialChange(index, 'grade', e.target.value)}
                      />
                    </div>
                    <div className="supa__field">
                      <label htmlFor={`supa-mat-spec-${index}`}>{t('supAssignSpec')}</label>
                      <input
                        id={`supa-mat-spec-${index}`}
                        value={row.specification}
                        onChange={(e) => handleMaterialChange(index, 'specification', e.target.value)}
                      />
                    </div>
                    <div className="supa__field">
                      <label htmlFor={`supa-mat-qty-${index}`}>{t('supAssignQty')}</label>
                      <input
                        id={`supa-mat-qty-${index}`}
                        type="number"
                        min="0"
                        value={row.quantity}
                        onChange={(e) => handleMaterialChange(index, 'quantity', e.target.value)}
                      />
                    </div>
                    <div className="supa__field">
                      <label htmlFor={`supa-mat-unit-${index}`}>{t('supAssignUnit')}</label>
                      <select
                        id={`supa-mat-unit-${index}`}
                        className="supa__unit"
                        value={row.quantityUnit}
                        onChange={(e) => handleMaterialChange(index, 'quantityUnit', e.target.value)}
                      >
                        {MATERIAL_UNITS.map((u) => (
                          <option key={u} value={u}>
                            {u}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  {errors.materials?.[index] && (
                    <p className="supa__err">{errors.materials[index]}</p>
                  )}
                </div>
              ))}
              <button type="button" className="supa__add" onClick={addMaterial}>
                + {t('supAssignAddMaterial')}
              </button>
            </section>
            {/* 6. Finished products — repeatable cards, each with a nested
                dimensions list (the API's finished_products[].dimensions[]). */}
            <section>
              <h2 className="supa__heading">{t('supAssignProducts')}</h2>
              {finishedProducts.map((product, index) => (
                <div className="supa__card" key={index}>
                  <div className="supa__card-top">
                    <span className="supa__card-tag">
                      {t('supAssignProductName')} {index + 1}
                    </span>
                    {finishedProducts.length > 1 && (
                      <button type="button" className="supa__remove" onClick={() => removeProduct(index)}>
                        <XIcon size={12} aria-hidden="true" />
                        {t('supAssignRemove')}
                      </button>
                    )}
                  </div>
                  <div className="supa__grid">
                    <div className="supa__field supa__field--wide">
                      <label htmlFor={`supa-prod-name-${index}`}>{t('supAssignProductName')}</label>
                      <input
                        id={`supa-prod-name-${index}`}
                        value={product.productName}
                        onChange={(e) => handleProductChange(index, 'productName', e.target.value)}
                      />
                    </div>
                    <div className="supa__field">
                      <label htmlFor={`supa-prod-grade-${index}`}>{t('supAssignGrade')}</label>
                      <input
                        id={`supa-prod-grade-${index}`}
                        value={product.grade}
                        onChange={(e) => handleProductChange(index, 'grade', e.target.value)}
                      />
                    </div>
                    <div className="supa__field">
                      <label htmlFor={`supa-prod-qty-${index}`}>{t('supAssignTarget')}</label>
                      <input
                        id={`supa-prod-qty-${index}`}
                        type="number"
                        min="1"
                        value={product.quantityTarget}
                        onChange={(e) => handleProductChange(index, 'quantityTarget', e.target.value)}
                      />
                    </div>
                    <div className="supa__field">
                      <label htmlFor={`supa-prod-unit-${index}`}>{t('supAssignUnit')}</label>
                      <select
                        id={`supa-prod-unit-${index}`}
                        className="supa__unit"
                        value={product.quantityUnit}
                        onChange={(e) => handleProductChange(index, 'quantityUnit', e.target.value)}
                      >
                        {PRODUCT_UNITS.map((u) => (
                          <option key={u} value={u}>
                            {u}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Nested dimensions — add/remove rows per product. */}
                  <div className="supa__dims-block">
                    <h3 className="supa__subheading">{t('supAssignDimensions')}</h3>
                    {product.dimensions.map((dim, dimIndex) => (
                      <div className="supa__dim-row" key={dimIndex}>
                        <input
                          className="supa__dim-input"
                          placeholder={t('supAssignDimName')}
                          aria-label={t('supAssignDimName')}
                          value={dim.dimensionName}
                          onChange={(e) =>
                            handleDimensionChange(index, dimIndex, 'dimensionName', e.target.value)
                          }
                        />
                        <input
                          className="supa__dim-input"
                          placeholder={t('supAssignDimValue')}
                          aria-label={t('supAssignDimValue')}
                          value={dim.dimensionValue}
                          onChange={(e) =>
                            handleDimensionChange(index, dimIndex, 'dimensionValue', e.target.value)
                          }
                        />
                        <select
                          className="supa__dim-unit"
                          aria-label={t('supAssignUnit')}
                          value={dim.unit}
                          onChange={(e) => handleDimensionChange(index, dimIndex, 'unit', e.target.value)}
                        >
                          {DIMENSION_UNITS.map((u) => (
                            <option key={u} value={u}>
                              {u}
                            </option>
                          ))}
                        </select>
                        {product.dimensions.length > 1 && (
                          <button
                            type="button"
                            className="supa__dim-remove"
                            aria-label={t('supAssignRemove')}
                            onClick={() => removeDimension(index, dimIndex)}
                          >
                            <XIcon size={12} aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    ))}
                    <button
                      type="button"
                      className="supa__add supa__add--sm"
                      onClick={() => addDimension(index)}
                    >
                      + {t('supAssignAddDim')}
                    </button>
                  </div>
                  {errors.products?.[index] && (
                    <p className="supa__err">{errors.products[index]}</p>
                  )}
                </div>
              ))}
              <button type="button" className="supa__add" onClick={addProduct}>
                + {t('supAssignAddProduct')}
              </button>
            </section>
            {/* 7. Priority chips. */}
            <section>
              <h2 className="supa__heading">{t('supAssignPriority')}</h2>
              <div className="supa__prio">
                {PRIORITY_OPTIONS.map((option) => (
                  <button
                    type="button"
                    key={option.id}
                    className={`supa__prio-chip${priority === option.id ? ' supa__prio-chip--on' : ''} supa__prio-chip--${option.id}`}
                    onClick={() => setPriority(option.id)}
                  >
                    <span className={`supa__prio-dot supa__prio-dot--${option.id}`} aria-hidden="true" />
                    {t(option.labelKey)}
                  </button>
                ))}
              </div>
            </section>

            {/* 8. Preview opens the summary card below. */}
            <div className="supa__actions">
              <PrimaryButton onClick={handlePreview} disabled={!selectedEmployeeId}>
                {t('supAssignPreview')}
              </PrimaryButton>
            </div>
          </>
        ) : (
          /* 9. Preview — the summary card with Confirm / Back. */
          <section className="supa__preview">
            <h2 className="supa__heading">{t('supAssignPreview')}</h2>
            <div className="supa__prev-row">
              <span className="supa__prev-label">{t('supAssignJobTitle')}</span>
              <span className="supa__prev-value">{form.title}</span>
            </div>
            <div className="supa__prev-row">
              <span className="supa__prev-label">{t('supAssignEmployee')}</span>
              <span className="supa__prev-value">
                {selectedRow?.name} · {selectedEmployeeId}
              </span>
            </div>
            <div className="supa__prev-row">
              <span className="supa__prev-label">{t('allotMachineNo')}</span>
              <span className="supa__prev-value">
                {MACHINE_LIST.find((m) => m.id === machineId)?.name ?? machineId}
              </span>
            </div>
            <div className="supa__prev-row">
              <span className="supa__prev-label">{t('supAssignProductType')}</span>
              <span className="supa__prev-value">{form.productType}</span>
            </div>
            <div className="supa__prev-row">
              <span className="supa__prev-label">{t('supAssignQtyTarget')}</span>
              <span className="supa__prev-value">{form.quantityTarget}</span>
            </div>
            {String(form.ratePerUnit).trim() !== '' && (
              <div className="supa__prev-row">
                <span className="supa__prev-label">{t('supAssignRate')}</span>
                <span className="supa__prev-value">{form.ratePerUnit}</span>
              </div>
            )}
            <div className="supa__prev-row">
              <span className="supa__prev-label">{t('supAssignDueDate')}</span>
              <span className="supa__prev-value">{form.dueDate}</span>
            </div>
            <div className="supa__prev-row">
              <span className="supa__prev-label">{t('supAssignMaterials')}</span>
              <span className="supa__prev-list">
                {rawMaterials.map((m, i) => (
                  <span className="supa__prev-item" key={i}>
                    <strong>{m.materialName}</strong>
                    <small>
                      {m.quantity} {m.quantityUnit}
                      {m.grade ? ` · ${m.grade}` : ''}
                      {m.specification ? ` · ${m.specification}` : ''}
                    </small>
                  </span>
                ))}
              </span>
            </div>
            <div className="supa__prev-row">
              <span className="supa__prev-label">{t('supAssignProducts')}</span>
              <span className="supa__prev-list">
                {finishedProducts.map((p, i) => (
                  <span className="supa__prev-item" key={i}>
                    <strong>{p.productName}</strong>
                    <small>
                      {p.quantityTarget} {p.quantityUnit}
                      {p.grade ? ` · ${p.grade}` : ''}
                    </small>
                    {p.dimensions.some((d) => d.dimensionName.trim() && d.dimensionValue.trim()) && (
                      <small className="supa__prev-dims-line">
                        {p.dimensions
                          .filter((d) => d.dimensionName.trim() && d.dimensionValue.trim())
                          .map((d) => `${d.dimensionName} ${d.dimensionValue} ${d.unit}`)
                          .join(' · ')}
                      </small>
                    )}
                  </span>
                ))}
              </span>
            </div>
            <div className="supa__prev-row">
              <span className="supa__prev-label">{t('supAssignPriority')}</span>
              <span className={`supa__prio-dot supa__prio-dot--${priority}`} aria-hidden="true" />
              <span className="supa__prev-value">
                {t(PRIORITY_OPTIONS.find((p) => p.id === priority)?.labelKey ?? 'supAssignNormal')}
              </span>
            </div>
            <div className="supa__actions">
              <PrimaryButton onClick={handleConfirm} disabled={submitting}>
                {submitting
                  ? t('supAssignSubmitting')
                  : reassigning
                    ? t('supAssignReassign')
                    : t('supAssignConfirm')}
              </PrimaryButton>
            </div>
            <button type="button" className="supa__back" onClick={() => setPreviewing(false)}>
              {t('supAssignBack')}
            </button>
          </section>
        )}

        {/* 10. Recent assignments — demo seeds plus everything confirmed
            on this screen. */}
        <section>
          <h2 className="supa__heading">{t('supAssignHistory')}</h2>
          <div className="supa__history">
            {assignments.slice(0, 4).map((item) => (
              <div className="supa__hist-row" key={item.id}>
                <span className="supa__avatar supa__avatar--sm" aria-hidden="true">
                  {initials(item.employeeName)}
                </span>
                <span className="supa__hist-text">
                  <strong>{item.employeeName}</strong>
                  <small>
                    {item.machineId} · {item.material}
                  </small>
                </span>
                <span className={`supa__prio-dot supa__prio-dot--${item.priority ?? 'normal'}`} aria-hidden="true" />
              </div>
            ))}
          </div>
        </section>
      </main>

      <SupervisorBottomNav active="home" onReports={onOpenReports} onAlerts={onOpenAlerts} />

      <Toast message={toast} onClose={() => setToast(null)} />
    </div>
  );
}
