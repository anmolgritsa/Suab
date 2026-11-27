/**
 * jobPresets.js — built-in "Preset jobs" templates for the supervisor's
 * assignment form.
 *
 * Each preset is a complete job in the same shape the assignment form (and
 * the Supabase assignments API) uses, so selecting one auto-fills every
 * field — title, description, machine, product type, quantities, rate, due
 * date, raw materials and finished products with their dimensions — and the
 * supervisor can still edit anything afterwards.
 *
 * Field names mirror the form state (camelCase); the screen's payload
 * builder maps them onto the API's snake_case body. Material names reuse
 * the app's ASSIGNMENT_MATERIALS list (data/assignments.js) so the
 * material dropdowns stay consistent.
 */

/** The first available machine is suggested per preset; the supervisor can
    always change it in the machine dropdown. */
export const JOB_PRESETS = [
  /* ### preset-bolt */
  {
    id: 'bolt-size-12',
    label: 'Bolt Size 12',
    title: 'Bolt Size 12',
    description:
      'Turn, thread and chamfer M12 hex head bolts on the lathe. Deburr ' +
      'every piece and spot-check thread fit with the go/no-go gauge.',
    machineNumber: 'M-01',
    productType: 'Fasteners',
    quantityTarget: 500,
    ratePerUnit: 5,
    dueInDays: 3,
    rawMaterials: [
      {
        materialName: 'Stainless Steel Rods',
        grade: '304',
        specification: '12 mm dia round bar',
        quantity: 120,
        quantityUnit: 'kg',
      },
    ],
    finishedProducts: [
      {
        productName: 'Hex Bolt M12',
        grade: '304',
        quantityTarget: 500,
        quantityUnit: 'pcs',
        dimensions: [
          { dimensionName: 'Length', dimensionValue: '30', unit: 'mm' },
          { dimensionName: 'Diameter', dimensionValue: '12', unit: 'mm' },
          { dimensionName: 'Thread Pitch', dimensionValue: '1.75', unit: 'mm' },
        ],
      },
    ],
  },
  /* ### endpreset-bolt */

  /* ### preset-gearshaft */
  {
    id: 'gear-shaft-machining',
    label: 'Gear Shaft Machining',
    title: 'Gear Shaft Machining',
    description:
      'Machine gear shafts to drawing: face, turn the bearing seats, cut ' +
      'the keyway and polish the journals. Check runout before batching.',
    machineNumber: 'M-02',
    productType: 'Machined Components',
    quantityTarget: 200,
    ratePerUnit: 18,
    dueInDays: 5,
    rawMaterials: [
      {
        materialName: 'Stainless Steel Rods',
        grade: '316',
        specification: '25 mm dia round bar',
        quantity: 200,
        quantityUnit: 'kg',
      },
    ],
    finishedProducts: [
      {
        productName: 'Gear Shaft',
        grade: '316',
        quantityTarget: 200,
        quantityUnit: 'pcs',
        dimensions: [
          { dimensionName: 'Length', dimensionValue: '250', unit: 'mm' },
          { dimensionName: 'Diameter', dimensionValue: '25', unit: 'mm' },
          { dimensionName: 'Runout', dimensionValue: '0.02', unit: 'mm' },
        ],
      },
    ],
  },
  /* ### endpreset-gearshaft */

  /* ### preset-weldframe */
  {
    id: 'welding-frame-assembly',
    label: 'Welding Frame Assembly',
    title: 'Welding Frame Assembly',
    description:
      'Cut square tube to length, jig-align the frame and weld all four ' +
      'corners. Grind the welds flush and inspect every joint.',
    machineNumber: 'M-03',
    productType: 'Fabrication',
    quantityTarget: 40,
    ratePerUnit: 45,
    dueInDays: 7,
    rawMaterials: [
      {
        materialName: 'Stainless Steel Welded Pipes & Tubes',
        grade: '304',
        specification: '25 mm square tube, 2 mm wall',
        quantity: 60,
        quantityUnit: 'm',
      },
      {
        materialName: 'Stainless Steel Sheets',
        grade: '304',
        specification: '2 mm thick sheet',
        quantity: 25,
        quantityUnit: 'kg',
      },
    ],
    finishedProducts: [
      {
        productName: 'Welded Frame',
        grade: '304',
        quantityTarget: 40,
        quantityUnit: 'pcs',
        dimensions: [
          { dimensionName: 'Width', dimensionValue: '600', unit: 'mm' },
          { dimensionName: 'Height', dimensionValue: '400', unit: 'mm' },
          { dimensionName: 'Depth', dimensionValue: '200', unit: 'mm' },
        ],
      },
    ],
  },
  /* ### endpreset-weldframe */

  /* ### preset-sheetcutting */
  {
    id: 'sheet-metal-cutting',
    label: 'Sheet Metal Cutting',
    title: 'Sheet Metal Cutting',
    description:
      'Guillotine-cut sheet blanks to size from the 1250 mm wide stock. ' +
      'Stack by batch and deburr every edge before inspection.',
    machineNumber: 'M-01',
    productType: 'Sheet Metal',
    quantityTarget: 800,
    ratePerUnit: 3,
    dueInDays: 2,
    rawMaterials: [
      {
        materialName: 'Stainless Steel Sheets',
        grade: '304',
        specification: '1.5 mm thick, 1250 mm wide',
        quantity: 300,
        quantityUnit: 'kg',
      },
    ],
    finishedProducts: [
      {
        productName: 'Cut Sheet Blank',
        grade: '304',
        quantityTarget: 800,
        quantityUnit: 'pcs',
        dimensions: [
          { dimensionName: 'Length', dimensionValue: '600', unit: 'mm' },
          { dimensionName: 'Width', dimensionValue: '250', unit: 'mm' },
          { dimensionName: 'Thickness', dimensionValue: '1.5', unit: 'mm' },
        ],
      },
    ],
  },
  /* ### endpreset-sheetcutting */

  /* ### preset-pipebending */
  {
    id: 'pipe-bending',
    label: 'Pipe Bending',
    title: 'Pipe Bending',
    description:
      'Bend 20 mm pipe to a 90 degree bend on the tube bender. Check the ' +
      'bend radius with the template and cap the ends after cutting.',
    machineNumber: 'M-04',
    productType: 'Pipe Fittings',
    quantityTarget: 150,
    ratePerUnit: 8,
    dueInDays: 4,
    rawMaterials: [
      {
        materialName: 'Stainless Steel Welded Pipes & Tubes',
        grade: '316',
        specification: '20 mm dia pipe, 2 mm wall',
        quantity: 90,
        quantityUnit: 'm',
      },
    ],
    finishedProducts: [
      {
        productName: 'Bent Pipe 90°',
        grade: '316',
        quantityTarget: 150,
        quantityUnit: 'pcs',
        dimensions: [
          { dimensionName: 'Bend Radius', dimensionValue: '40', unit: 'mm' },
          { dimensionName: 'Leg Length', dimensionValue: '300', unit: 'mm' },
          { dimensionName: 'Wall Thickness', dimensionValue: '2', unit: 'mm' },
        ],
      },
    ],
  },
  /* ### endpreset-pipebending */

  /* ### preset-coilslitting */
  {
    id: 'coil-slitting',
    label: 'Coil Slitting',
    title: 'Coil Slitting',
    description:
      'Slit the wide coil into 50 mm strips on the slitting line. Recoil ' +
      'each strip, band it and label the batch before dispatch.',
    machineNumber: 'M-02',
    productType: 'Coil Processing',
    quantityTarget: 1200,
    ratePerUnit: 2,
    dueInDays: 3,
    rawMaterials: [
      {
        materialName: 'Stainless Steel Coils',
        grade: '304',
        specification: '0.5 mm thick, 1250 mm wide coil',
        quantity: 500,
        quantityUnit: 'kg',
      },
    ],
    finishedProducts: [
      {
        productName: 'Slit Coil Strip',
        grade: '304',
        quantityTarget: 1200,
        quantityUnit: 'pcs',
        dimensions: [
          { dimensionName: 'Width', dimensionValue: '50', unit: 'mm' },
          { dimensionName: 'Thickness', dimensionValue: '0.5', unit: 'mm' },
        ],
      },
    ],
  },
  /* ### endpreset-coilslitting */
];
