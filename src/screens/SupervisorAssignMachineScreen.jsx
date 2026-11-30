/**
 * SupervisorAssignMachineScreen.jsx — "Assign Machine" (supervisor workflow).
 *
 * Opened from the Supervisor dashboard's "Assign Machine" action card
 * (App.jsx routes Employee ID 9977 here). The supervisor picks a worker and
 * a machine, picks a catalogue product — the job, raw-material and
 * finished-product fields auto-fill from the finished-products API and stay
 * editable — previews the assignment and confirms it.
 *
 * Layout, top to bottom:
 *   1. top bar      SUAB company logo + language dropdown
 *   2. back chip    round back button → the supervisor dashboard
 *   3. title        "Assign Machine" + one-line hint
 *   4. live data    both Supervisor APIs (utils/supervisorApi.js) load on
 *                   open: labourers-checkin fills the employee roster,
 *                   finished-products fills the catalogue dropdown right
 *                   after the labour list plus the product/material
 *                   dropdowns —
 *                   picking a catalogue product auto-fills the whole form
 *                   (the job, raw materials, product + dimensions) and
 *                   everything stays editable. Each API-fed section has
 *                   its own loading / error / empty state; no demo data
 *   5. employees    compact roster of today's labourers (the
 *                   labourers-checkin API) — avatar, name, employee code,
 *                   phone and a status badge (green "Assigned · M-xx" /
 *                   "Checked In" / amber "Not Checked In"); tapping a row
 *                   selects the worker
 *   6. machine      Machine 01–04 dropdown, color-coded by status
 *                   (Available / Assigned / Maintenance) — the first
 *                   available machine is auto-suggested; a worker who is
 *                   already assigned gets the reassign note
 *   7. materials    raw-materials repeater — material, grade,
 *                   specification, quantity + unit; rows can be added and
 *                   removed
 *   8. products     finished-products repeater — product name, grade,
 *                   target quantity + unit, each with a nested dimensions
 *                   list (dimension, value, unit) that can be added and
 *                   removed
 *   9. priority     Normal / High / Urgent color-coded chips
 *  10. preview      summary card (job, employee, machine, materials,
 *                   products, priority) with Confirm / Back
 *  11. history      recent assignments confirmed on this screen (the
 *                   demo seeds are never shown)
 *  12. bottom nav   the shared SupervisorBottomNav — Home is active,
 *                   Reports opens the reports screen, Alerts opens the
 *                   alerts screen
 *
 * Submission: the form is validated first (required fields are marked
 * inline), then POSTed through the supervisor API client
 * (utils/supervisorApi.js createSupervisorAssignment → POST
 * /supervisor/assignments) with the same Supabase session the login and
 * map gate use; the payload carries the selected labourer's API id as
 * labour_id. On success the assignment is also written to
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

import { useCallback, useEffect, useState } from 'react';
import BrandLogo from '../components/BrandLogo.jsx';
import LanguageDropdown from '../components/LanguageDropdown.jsx';
import PrimaryButton from '../components/PrimaryButton.jsx';
import SupervisorBottomNav from '../components/SupervisorBottomNav.jsx';
import Toast from '../components/Toast.jsx';
import { useI18n } from '../i18n.jsx';
import { getSession, todayKey } from '../utils/storage.js';
import {
  MACHINE_LIST,
  PRIORITY_OPTIONS,
  getAssignments,
  getEmployeeAssignment,
  getMachineStatuses,
  saveAssignment,
  setMachineStatus,
} from '../data/assignments.js';
import {
  createSupervisorAssignment,
  fetchFinishedProducts,
  fetchLabourersCheckIn,
} from '../utils/supervisorApi.js';
import {
  ArrowLeftIcon,
  ChevronDownIcon,
  CogIcon,
  PackageIcon,
  RefreshIcon,
  XIcon,
} from '../components/icons.jsx';

/* Unit dropdown options — the app's "predefined options, no typing"
   convention for enumerated fields. */
const MATERIAL_UNITS = ['kg', 't', 'm', 'pcs', 'l'];
const PRODUCT_UNITS = ['pcs', 'kg', 't', 'm'];
const DIMENSION_UNITS = ['mm', 'cm', 'm', 'in'];

/* Blank rows for the two repeaters (and a dimension row). Material and
   product names start empty — the supervisor picks from the API's lists. */
const emptyMaterial = () => ({
  materialName: '',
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

  // The form: worker → machine → catalogue product → raw materials →
  // finished products → priority.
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

  // Live data from the Supervisor API, fetched automatically when the
  // screen opens: the labourers with their attendance details (the employee
  // list) and the finished-product catalogue (the product + raw-material
  // sections). Each has its own loading / error state so one failing call
  // never blocks the other.
  const [labourers, setLabourers] = useState([]);
  const [labourersLoading, setLabourersLoading] = useState(true);
  const [labourersError, setLabourersError] = useState(null);
  const [products, setProducts] = useState([]);
  const [productsLoading, setProductsLoading] = useState(true);
  const [productsError, setProductsError] = useState(null);
  // The catalogue dropdown right after the labour list: which finished
  // product (by API id — names can repeat) the supervisor picked to
  // auto-fill.
  const [catalogueId, setCatalogueId] = useState('');

  /* ### remote data */
  // Both lists load on mount (screens remount on navigation, so every visit
  // fetches fresh data). State is only updated from the promise callbacks —
  // nothing is set synchronously in the effect body — and the loading flags
  // start as true from useState. The Retry buttons bump a token to re-run
  // the matching fetch; each request carries a cancelled guard so a stale
  // response never overwrites a newer one.
  const [labourersToken, setLabourersToken] = useState(0);
  const [productsToken, setProductsToken] = useState(0);

  useEffect(() => {
    let cancelled = false;
    fetchLabourersCheckIn()
      .then((sheet) => {
        if (cancelled) return;
        setLabourers(sheet.labourers ?? []);
        setLabourersError(null);
      })
      .catch((error) => {
        if (cancelled) return;
        setLabourersError(error.message || t('supAssignLoadError'));
      })
      .finally(() => {
        if (!cancelled) setLabourersLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [t, labourersToken]);

  useEffect(() => {
    let cancelled = false;
    fetchFinishedProducts()
      .then((catalogue) => {
        if (cancelled) return;
        setProducts(catalogue);
        setProductsError(null);
      })
      .catch((error) => {
        if (cancelled) return;
        setProductsError(error.message || t('supAssignLoadError'));
      })
      .finally(() => {
        if (!cancelled) setProductsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [t, productsToken]);

  // Retry handlers — event handlers, so they may set state synchronously;
  // the token bump re-runs the matching fetch effect.
  const loadLabourers = useCallback(() => {
    setLabourersLoading(true);
    setLabourersError(null);
    setLabourersToken((n) => n + 1);
  }, []);

  const loadProducts = useCallback(() => {
    setProductsLoading(true);
    setProductsError(null);
    setProductsToken((n) => n + 1);
  }, []);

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

  // The labourers from the API with each worker's current assignment
  // attached — the badge ("Assigned · M-02"), the attendance badge and the
  // reassign note all read from it.
  const employeeRows = labourers.map((labourer) => ({
    id: labourer.id,
    name: labourer.labour_name,
    code: labourer.employee_code,
    phone: labourer.phone,
    checkIn: labourer.check_in,
    checkOut: labourer.check_out,
    status: labourer.status,
    assignment: getEmployeeAssignment(labourer.id, assignments),
  }));
  const selectedRow = employeeRows.find((row) => row.id === selectedEmployeeId) ?? null;
  const reassigning = Boolean(selectedRow?.assignment);

  // Dropdown options built from the finished-products API — the material
  // names, product names and units are the catalogue's real values (no
  // hardcoded lists). Units merge the API's values with the standard ones
  // so a prefilled catalogue unit always has its option.
  const materialOptions = [
    ...new Set(
      products
        .flatMap((product) => (product.raw_materials ?? []).map((m) => m.material_name))
        .filter(Boolean),
    ),
  ].sort((a, b) => a.localeCompare(b));
  const productOptions = [
    ...new Set(products.map((product) => product.product_name).filter(Boolean)),
  ].sort((a, b) => a.localeCompare(b));
  const materialUnitOptions = [
    ...new Set([
      ...MATERIAL_UNITS,
      ...products.flatMap((product) =>
        (product.raw_materials ?? []).map((m) => m.quantity_unit),
      ),
    ]),
  ].filter(Boolean);
  const productUnitOptions = [
    ...new Set([...PRODUCT_UNITS, ...products.map((product) => product.quantity_unit)]),
  ].filter(Boolean);
  const dimensionUnitOptions = [
    ...new Set([
      ...DIMENSION_UNITS,
      ...products.flatMap((product) => (product.dimensions ?? []).map((d) => d.unit)),
    ]),
  ].filter(Boolean);

  // Everything confirmed on this screen, newest first — the demo seeds are
  // never shown on this screen.
  const recentAssignments = assignments.filter((item) => !item.demo).slice(0, 4);

  /* ### finished products (API catalogue) */
  // Picking a catalogue product auto-fills the row — grade, target quantity,
  // unit and its dimensions — and prefills the raw-materials section with
  // the product's associated raw materials (the API's raw_materials[]).
  // The catalogue's quantities are only a starting point: everything stays
  // editable afterwards.
  function handleProductSelect(index, productName) {
    const product = products.find((p) => p.product_name === productName);
    setFinishedProducts((rows) =>
      rows.map((row, i) => {
        if (i !== index) return row;
        if (!product) return { ...row, productName: '' };
        return {
          ...row,
          productName,
          grade: product.grade ?? '',
          quantityTarget:
            product.quantity_target == null ? '' : String(product.quantity_target),
          quantityUnit: product.quantity_unit || row.quantityUnit,
          dimensions: (product.dimensions ?? []).length
            ? product.dimensions.map((d) => ({
                dimensionName: d.dimension_name ?? '',
                dimensionValue:
                  d.dimension_value == null ? '' : String(d.dimension_value),
                unit: d.unit || DIMENSION_UNITS[0],
              }))
            : [emptyDimension()],
        };
      }),
    );
    if (product && (product.raw_materials ?? []).length) {
      setRawMaterials(
        product.raw_materials.map((m) => ({
          materialName: m.material_name ?? '',
          grade: m.grade ?? '',
          specification: m.specification ?? '',
          quantity: m.quantity == null ? '' : String(m.quantity),
          quantityUnit: m.quantity_unit || MATERIAL_UNITS[0],
        })),
      );
      clearSectionError('materials');
    }
    clearSectionError('products');
  }

  /* ### catalogue auto-fill (above the raw materials) */
  // Picking a finished product from the dropdown above the raw materials
  // fills the whole form from the fetched record — job title, description
  // (composed from the record's grade + dimensions), product type, target
  // quantity, the raw-material rows and the finished-product row with its
  // dimensions.
  // Everything stays editable afterwards; fields the catalogue doesn't
  // carry (rate, due date, machine, priority) are left untouched. Selecting
  // the placeholder again never wipes what the supervisor has typed.
  function handleCatalogueSelect(id) {
    setCatalogueId(id);
    if (!id) return;
    const product = products.find((p) => p.id === id);
    if (!product) return;
    const dims = (product.dimensions ?? []).map((d) => ({
      dimensionName: d.dimension_name ?? '',
      dimensionValue: d.dimension_value == null ? '' : String(d.dimension_value),
      unit: d.unit || DIMENSION_UNITS[0],
    }));
    setForm((current) => ({
      ...current,
      title: product.product_name ?? '',
      description: [
        product.grade ? `Grade ${product.grade}` : '',
        ...dims
          .filter((d) => d.dimensionName && d.dimensionValue)
          .map((d) => `${d.dimensionName} ${d.dimensionValue} ${d.unit}`),
      ]
        .filter(Boolean)
        .join(' ^ '),
      productType: product.product_name ?? '',
      quantityTarget:
        product.quantity_target == null ? '' : String(product.quantity_target),
    }));
    setRawMaterials(
      (product.raw_materials ?? []).length
        ? product.raw_materials.map((m) => ({
            materialName: m.material_name ?? '',
            grade: m.grade ?? '',
            specification: m.specification ?? '',
            quantity: m.quantity == null ? '' : String(m.quantity),
            quantityUnit: m.quantity_unit || MATERIAL_UNITS[0],
          }))
        : [emptyMaterial()],
    );
    setFinishedProducts([
      {
        productName: product.product_name ?? '',
        grade: product.grade ?? '',
        quantityTarget:
          product.quantity_target == null ? '' : String(product.quantity_target),
        quantityUnit: product.quantity_unit || PRODUCT_UNITS[0],
        dimensions: dims.length ? dims : [emptyDimension()],
      },
    ]);
    setErrors((current) => {
      const next = { ...current };
      delete next.title;
      delete next.description;
      delete next.productType;
      delete next.quantityTarget;
      delete next.materials;
      delete next.products;
      return next;
    });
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
  // Required: machine; every material row needs a name + quantity; every
  // product row a name + target quantity; a dimension row needs name AND
  // value together (fully empty rows are dropped at submit). The job fields
  // (title, description, product type, quantity, due date) have no inputs —
  // they come from the catalogue auto-fill and get payload fallbacks.
  function validate() {
    const next = {};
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

  /* ### job details resolution */
  // The job-details inputs were removed — the catalogue dropdown fills these
  // fields and the finished-product rows back them up. A blank job field
  // falls back to the first (validated) product row and the due date to
  // today, so the payload and preview stay complete without the section.
  function resolvedJob() {
    const first = finishedProducts[0];
    const fallbackName = first?.productName.trim() || '';
    return {
      title: form.title.trim() || fallbackName || 'Work Assignment',
      description: form.description.trim(),
      productType: form.productType.trim() || fallbackName,
      quantityTarget: Number(form.quantityTarget) || Number(first?.quantityTarget) || 0,
      dueDate: form.dueDate || todayKey(),
    };
  }

  /* ### payload */
  // The supervisor assignments API body — exactly the shape the edge
  // function accepts. labour_id is the selected labourer's API id; empty
  // dimension rows are dropped; rate_per_unit and supervisor stay null
  // when left blank.
  function buildPayload() {
    const job = resolvedJob();
    return {
      labour_id: selectedEmployeeId,
      title: job.title,
      description: job.description,
      machine_number: machineId,
      product_type: job.productType,
      quantity_target: job.quantityTarget,
      rate_per_unit: String(form.ratePerUnit).trim() === '' ? null : Number(form.ratePerUnit),
      due_date: job.dueDate,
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
      await createSupervisorAssignment(buildPayload());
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
    const employee = labourers.find((l) => l.id === selectedEmployeeId);
    const previous = getEmployeeAssignment(selectedEmployeeId);
    const record = {
      id: `asg-${Date.now()}`,
      employeeId: selectedEmployeeId,
      employeeName: employee?.labour_name ?? selectedEmployeeId,
      machineId,
      material: rawMaterials[0]?.materialName ?? '',
      output: { targetQuantity: resolvedJob().quantityTarget },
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
    setCatalogueId('');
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
            {/* 1. Employee roster — the labourers from the API; tap a row
                to select the worker. */}
            <section>
              <h2 className="supa__heading">{t('supAssignEmployee')}</h2>
              {labourersLoading ? (
                <p className="supa__state">{t('supAssignLoading')}</p>
              ) : labourersError ? (
                <div className="supa__state supa__state--error">
                  <p>{labourersError}</p>
                  <button type="button" className="supa__retry" onClick={loadLabourers}>
                    <RefreshIcon size={14} aria-hidden="true" />
                    {t('supAssignRetry')}
                  </button>
                </div>
              ) : employeeRows.length === 0 ? (
                <p className="supa__state">{t('supAssignNoLabourers')}</p>
              ) : (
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
                        <small>
                          {row.code}
                          {row.phone ? ` · ${row.phone}` : ''}
                        </small>
                      </span>
                      <span
                        className={`supa__badge ${
                          row.assignment || row.checkIn ? 'supa__badge--on' : 'supa__badge--off'
                        }`}
                      >
                        {row.assignment
                          ? fill(t('supAssignBadgeAssigned'), { machine: row.assignment.machineId })
                          : row.checkIn
                            ? t('supAssignCheckedIn')
                            : t('supAssignNotCheckedIn')}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </section>
            {/* 2. Finished-product catalogue — the dropdown right after the
                labour list. Picking a product auto-fills the whole form from
                the fetched record (job details, raw materials, finished
                product + dimensions); everything stays editable. */}
            <section>
              <label className="supa__label" htmlFor="supa-catalogue">
                {t('supAssignCatalogueLabel')}
              </label>
              {productsLoading ? (
                <p className="supa__state">{t('supAssignLoading')}</p>
              ) : productsError ? (
                <div className="supa__state supa__state--error">
                  <p>{productsError}</p>
                  <button type="button" className="supa__retry" onClick={loadProducts}>
                    <RefreshIcon size={14} aria-hidden="true" />
                    {t('supAssignRetry')}
                  </button>
                </div>
              ) : products.length === 0 ? (
                <p className="supa__state">{t('supAssignNoProducts')}</p>
              ) : (
                <div className="supa__select-wrap">
                  <PackageIcon size={18} aria-hidden="true" />
                  <select
                    id="supa-catalogue"
                    className="supa__select"
                    value={catalogueId}
                    onChange={(e) => handleCatalogueSelect(e.target.value)}
                  >
                    <option value="">{t('supAssignCataloguePlaceholder')}</option>
                    {products.map((product) => (
                      <option key={product.id} value={product.id}>
                        {product.product_name}
                        {product.grade ? ` · ${product.grade}` : ''}
                      </option>
                    ))}
                  </select>
                  <ChevronDownIcon size={16} aria-hidden="true" />
                </div>
              )}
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
            {/* 4. Raw materials — repeatable rows, each matching the API's
                raw_materials[] entry. */}
            <section>
              <h2 className="supa__heading">{t('supAssignMaterials')}</h2>
              {productsLoading && <p className="supa__state">{t('supAssignLoading')}</p>}
              {productsError && (
                <div className="supa__state supa__state--error">
                  <p>{productsError}</p>
                  <button type="button" className="supa__retry" onClick={loadProducts}>
                    <RefreshIcon size={14} aria-hidden="true" />
                    {t('supAssignRetry')}
                  </button>
                </div>
              )}
              {!productsLoading && !productsError && materialOptions.length === 0 && (
                <p className="supa__state">{t('supAssignNoProducts')}</p>
              )}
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
                          <option value="">{t('supAssignMaterialPlaceholder')}</option>
                          {materialOptions.map((option) => (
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
                        {materialUnitOptions.map((u) => (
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
            {/* 5. Finished products — repeatable cards, each with a nested
                dimensions list (the API's finished_products[].dimensions[]). */}
            <section>
              <h2 className="supa__heading">{t('supAssignProducts')}</h2>
              {productsLoading && <p className="supa__state">{t('supAssignLoading')}</p>}
              {productsError && (
                <div className="supa__state supa__state--error">
                  <p>{productsError}</p>
                  <button type="button" className="supa__retry" onClick={loadProducts}>
                    <RefreshIcon size={14} aria-hidden="true" />
                    {t('supAssignRetry')}
                  </button>
                </div>
              )}
              {!productsLoading && !productsError && productOptions.length === 0 && (
                <p className="supa__state">{t('supAssignNoProducts')}</p>
              )}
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
                      <div className="supa__select-wrap supa__select-wrap--tight">
                        <PackageIcon size={16} aria-hidden="true" />
                        <select
                          id={`supa-prod-name-${index}`}
                          className="supa__select"
                          value={product.productName}
                          onChange={(e) => handleProductSelect(index, e.target.value)}
                        >
                          <option value="">{t('supAssignProductPlaceholder')}</option>
                          {productOptions.map((option) => (
                            <option key={option} value={option}>
                              {option}
                            </option>
                          ))}
                        </select>
                        <ChevronDownIcon size={14} aria-hidden="true" />
                      </div>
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
                        {productUnitOptions.map((u) => (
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
                          {dimensionUnitOptions.map((u) => (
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
            {/* 6. Priority chips. */}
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

            {/* 7. Preview opens the summary card below. */}
            <div className="supa__actions">
              <PrimaryButton onClick={handlePreview} disabled={!selectedEmployeeId}>
                {t('supAssignPreview')}
              </PrimaryButton>
            </div>
          </>
        ) : (
          /* 8. Preview — the summary card with Confirm / Back. */
          <section className="supa__preview">
            <h2 className="supa__heading">{t('supAssignPreview')}</h2>
            <div className="supa__prev-row">
              <span className="supa__prev-label">{t('supAssignJobTitle')}</span>
              <span className="supa__prev-value">{resolvedJob().title}</span>
            </div>
            <div className="supa__prev-row">
              <span className="supa__prev-label">{t('supAssignEmployee')}</span>
              <span className="supa__prev-value">
                {selectedRow?.name} · {selectedRow?.code ?? selectedEmployeeId}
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
              <span className="supa__prev-value">{resolvedJob().productType}</span>
            </div>
            <div className="supa__prev-row">
              <span className="supa__prev-label">{t('supAssignQtyTarget')}</span>
              <span className="supa__prev-value">{resolvedJob().quantityTarget}</span>
            </div>
            <div className="supa__prev-row">
              <span className="supa__prev-label">{t('supAssignDueDate')}</span>
              <span className="supa__prev-value">{resolvedJob().dueDate}</span>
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

            {/* 9. Recent assignments — everything confirmed on this screen
            (the demo seeds are never shown). */}
        <section>
          <h2 className="supa__heading">{t('supAssignHistory')}</h2>
          <div className="supa__history">
            {recentAssignments.length === 0 && (
              <p className="supa__state">{t('supAssignHistoryEmpty')}</p>
            )}
            {recentAssignments.map((item) => (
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
