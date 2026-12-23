import { GoogleGenAI, Type } from '@google/genai'
import {
  ArrowDownToLine,
  Camera,
  Check,
  Clipboard,
  FileText,
  LoaderCircle,
  Moon,
  Settings,
  Sun,
  Upload,
  UserRound,
  X,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent } from 'react'

type ExtractedFields = {
  surname: string
  givenName: string
  otherNames: string
  dateOfBirth: string
  sex: 'Male' | 'Female' | ''
  nin: string
  primaryPhone: string
  secondaryPhone: string
  email: string
  poBox: string
  district: string
  county: string
  subCounty: string
  parish: string
  village: string
  address: string
  educationLevel: string
  educationComment: string
  disabilityTypeId: string
  otherDisability: string
  disabilityCauses: string[]
  householdSize: string
  livesInSlums: string
  hivStatus: string
  isSingleParent: string
  disabilitySeverityId: string
  functionalLimitation: string
}

type FaceCrop = { imageIndex: number; ymin: number; xmin: number; ymax: number; xmax: number }
type QueueFile = { id: string; file: File; mimeType: string; base64: string; preview?: string }
type DmisData = ExtractedFields & {
  financialYear: string
  quarter: string
  caretaking: string
  knowWhenBorn: string
  croppedPhoto: string
}

const emptyFields: ExtractedFields = {
  surname: '', givenName: '', otherNames: '', dateOfBirth: '', sex: '', nin: '',
  primaryPhone: '', secondaryPhone: '', email: '', poBox: '', district: '', county: '',
  subCounty: '', parish: '', village: '', address: '', educationLevel: '', educationComment: '',
  disabilityTypeId: '', otherDisability: '', disabilityCauses: [], householdSize: '', livesInSlums: '',
  hivStatus: '', isSingleParent: '', disabilitySeverityId: '', functionalLimitation: '',
}
const totalFieldCount = Object.keys(emptyFields).length
const disabilityTypeOptions = [
  { value: '1', label: 'DEAF' },
  { value: '2', label: 'DEAFBLIND' },
  { value: '3', label: 'BLINDNESS' },
  { value: '4', label: 'SPEECH & VOICE' },
  { value: '5', label: 'PHYSICAL DISABILITY' },
  { value: '6', label: 'MENTAL/INTELLECTUAL & NEUROLOGICAL' },
  { value: '7', label: 'LITTLE PEOPLE' },
  { value: '8', label: 'ALBINISM' },
  { value: '9', label: 'MULTIPLE DISABILITIES' },
  { value: '10', label: 'OTHER DISABILITY' },
]

const fieldGroups: { title: string; fields: { key: keyof ExtractedFields; label: string; type?: string; optionalWhenMissing?: boolean }[] }[] = [
  { title: 'Part 1A · Beneficiary details', fields: [
    { key: 'surname', label: 'Surname' }, { key: 'givenName', label: 'Given name' },
    { key: 'otherNames', label: 'Other names' }, { key: 'dateOfBirth', label: 'Date of birth', type: 'date' },
    { key: 'sex', label: 'Sex' }, { key: 'nin', label: 'National ID number (NIN)' },
  ] },
  { title: 'Part 1B · Contact information', fields: [
    { key: 'primaryPhone', label: 'Primary phone' }, { key: 'secondaryPhone', label: 'Secondary phone', optionalWhenMissing: true },
    { key: 'email', label: 'Email address', type: 'email', optionalWhenMissing: true },
    { key: 'poBox', label: 'P.O. Box', optionalWhenMissing: true },
  ] },
  { title: 'Part 2 · Location', fields: [
    { key: 'district', label: 'District' }, { key: 'county', label: 'County' },
    { key: 'subCounty', label: 'Sub-county' }, { key: 'parish', label: 'Parish' },
    { key: 'village', label: 'Village' }, { key: 'address', label: 'Physical address' },
  ] },
  { title: 'Part 3 · Education', fields: [
    { key: 'educationLevel', label: 'Education level' },
    { key: 'educationComment', label: 'Education comment', optionalWhenMissing: true },
  ] },
  { title: 'Part 4 · Disability & household', fields: [
    { key: 'disabilityTypeId', label: 'Disability type' },
    { key: 'otherDisability', label: 'Other disability', optionalWhenMissing: true },
    { key: 'disabilityCauses', label: 'Disability causes' },
    { key: 'householdSize', label: 'Household size' }, { key: 'livesInSlums', label: 'Lives in slums' },
    { key: 'hivStatus', label: 'HIV status' }, { key: 'isSingleParent', label: 'Single parent' },
  ] },
  { title: 'Part 5 · Functional assessment', fields: [
    { key: 'disabilitySeverityId', label: 'Disability severity' },
    { key: 'functionalLimitation', label: 'Functional limitation' },
  ] },
]

const promptText = `Analyze all attached images and PDF pages together as a single unified record. Combine details from front and back of IDs. If 'Target Person Name' is provided, extract ONLY details for that person. CRITICAL: If any field is missing, unreadable, or not explicitly present in the documents, return an empty string "" — NEVER guess, infer, or make up placeholder values.
Extract only the required and essential DMIS details. Combine the ID photocopy and the joint multi-person PDF/document into one unified record. Use the ID photocopy for NIN, date of birth, exact spelling of names, and residence. If 'Target Person Name' is provided, use it to identify only that person in the joint document and take that person's phone number, education, disability type/cause/severity, and household information from it; combine those details with the matching person's ID photocopy details. Return secondaryPhone, email, and poBox only when each is explicitly present. Return educationComment only when explicitly present. otherNames must only contain names explicitly shown on the ID. Map explicitly stated disability text to disabilityTypeId using these exact DMIS codes: "1" DEAF; "2" DEAFBLIND; "3" BLINDNESS; "4" SPEECH & VOICE; "5" PHYSICAL DISABILITY (including explicitly stated missing limbs or amputations); "6" MENTAL/INTELLECTUAL & NEUROLOGICAL; "7" LITTLE PEOPLE; "8" ALBINISM; "9" MULTIPLE DISABILITIES; "10" OTHER DISABILITY. Return "" when no disability type is stated. Never infer a disability type from unrelated details. Return otherDisability only when the document explicitly states a description for an "OTHER DISABILITY" classification; otherwise "". Return disabilityCauses as an array of explicitly stated causes, or [] if none are stated. Return householdSize only if stated. Return livesInSlums, hivStatus, and isSingleParent only when explicitly stated, otherwise "". Return disabilitySeverityId as "1", "2", or "3" only when explicitly stated, otherwise "". Return functionalLimitation only when explicitly stated, otherwise "". Use "" for every missing string field. Do not extract or infer Part 6 services or Part 7 support checkbox selections.
Look across all uploaded images for the person's photograph. PRIORITY RULE: If a separate physical passport-size photograph is stapled, clipped, or attached anywhere on the sheet (especially near the top corner), return the bounding box [ymin, xmin, ymax, xmax] of that attached passport photograph (cropping cleanly inside the photo's paper edges, excluding staples or surrounding white paper). Only fall back to the small portrait printed inside the National ID card itself if no separate passport photo is attached. faceCrop.imageIndex is the 0-based index of the image containing that chosen passport photo, or -1 if none exists. Provide coordinates normalized 0–1000.`

const responseSchema = {
  type: Type.OBJECT,
  properties: {
    surname: { type: Type.STRING }, givenName: { type: Type.STRING }, otherNames: { type: Type.STRING },
    dateOfBirth: { type: Type.STRING },
    sex: { type: Type.STRING, description: 'Male, Female, or empty string if not found' },
    nin: { type: Type.STRING }, primaryPhone: { type: Type.STRING }, secondaryPhone: { type: Type.STRING },
    email: { type: Type.STRING }, poBox: { type: Type.STRING }, district: { type: Type.STRING }, county: { type: Type.STRING },
    subCounty: { type: Type.STRING }, parish: { type: Type.STRING }, village: { type: Type.STRING },
    address: { type: Type.STRING }, educationLevel: { type: Type.STRING }, educationComment: { type: Type.STRING },
    disabilityTypeId: { type: Type.STRING, description: 'DMIS disability type code 1-10 mapped from explicitly stated text, or empty string if none' },
    otherDisability: { type: Type.STRING }, disabilityCauses: { type: Type.ARRAY, items: { type: Type.STRING } },
    householdSize: { type: Type.STRING }, livesInSlums: { type: Type.STRING }, hivStatus: { type: Type.STRING },
    isSingleParent: { type: Type.STRING }, disabilitySeverityId: { type: Type.STRING },
    functionalLimitation: { type: Type.STRING },
    faceCrop: {
      type: Type.OBJECT,
      description: 'Look across all uploaded images for the person\'s photograph. PRIORITY RULE: If a separate physical passport-size photograph is stapled, clipped, or attached anywhere on the sheet (especially near the top corner), return the bounding box [ymin, xmin, ymax, xmax] of that attached passport photograph (cropping cleanly inside the photo\'s paper edges, excluding staples or surrounding white paper). Only fall back to the small portrait printed inside the National ID card itself if no separate passport photo is attached. imageIndex is the 0-based index of the image containing that chosen passport photo, or -1 if none exists.',
      properties: {
        imageIndex: { type: Type.INTEGER }, ymin: { type: Type.INTEGER }, xmin: { type: Type.INTEGER },
        ymax: { type: Type.INTEGER }, xmax: { type: Type.INTEGER },
      },
      required: ['imageIndex', 'ymin', 'xmin', 'ymax', 'xmax'],
    },
  },
  required: [
    'surname', 'givenName', 'otherNames', 'dateOfBirth', 'sex', 'nin', 'primaryPhone', 'secondaryPhone',
    'email', 'poBox', 'district', 'county', 'subCounty', 'parish', 'village', 'address', 'educationLevel',
    'educationComment', 'disabilityTypeId', 'otherDisability', 'disabilityCauses', 'householdSize', 'livesInSlums', 'hivStatus',
    'isSingleParent', 'disabilitySeverityId', 'functionalLimitation', 'faceCrop',
  ],
}

function bytesToBase64(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer)
  let binary = ''
  const chunkSize = 0x8000
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize))
  }
  return btoa(binary)
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('This image could not be opened. Please try another photo.'))
    image.src = src
  })
}

async function compressImage(file: File) {
  const source = await loadImage(URL.createObjectURL(file))
  const scale = Math.min(1, 1600 / source.naturalWidth)
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(source.naturalWidth * scale)
  canvas.height = Math.round(source.naturalHeight * scale)
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Image compression is not available in this browser.')
  context.drawImage(source, 0, 0, canvas.width, canvas.height)
  const dataUrl = canvas.toDataURL('image/jpeg', 0.85)
  URL.revokeObjectURL(source.src)
  return { dataUrl, base64: dataUrl.split(',')[1] }
}

async function cropPortrait(sourceData: string, crop: FaceCrop) {
  const image = await loadImage(sourceData)
  const left = Math.max(0, Math.min(999, crop.xmin)) / 1000 * image.naturalWidth
  const top = Math.max(0, Math.min(999, crop.ymin)) / 1000 * image.naturalHeight
  const right = Math.max(1, Math.min(1000, crop.xmax)) / 1000 * image.naturalWidth
  const bottom = Math.max(1, Math.min(1000, crop.ymax)) / 1000 * image.naturalHeight
  const width = right - left
  const height = bottom - top
  if (width <= 0 || height <= 0) throw new Error('The portrait crop coordinates were invalid.')
  const padX = width * 0.02
  const padY = height * 0.02
  const x = Math.max(0, left - padX)
  const y = Math.max(0, top - padY)
  const cropWidth = Math.min(image.naturalWidth - x, width + padX * 2)
  const cropHeight = Math.min(image.naturalHeight - y, height + padY * 2)
  const canvas = document.createElement('canvas')
  let outputWidth = Math.max(1, Math.round(cropWidth))
  let outputHeight = Math.max(1, Math.round(cropHeight))
  canvas.width = outputWidth
  canvas.height = outputHeight
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Portrait cropping is not available in this browser.')
  let quality = 0.92
  let dataUrl = ''
  const maxBytes = 900 * 1024
  const drawCrop = () => {
    context.drawImage(image, x, y, cropWidth, cropHeight, 0, 0, outputWidth, outputHeight)
    dataUrl = canvas.toDataURL('image/jpeg', quality)
  }
  const getJpegBytes = () => {
    const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1)
    const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0
    return Math.floor(base64.length * 3 / 4) - padding
  }
  drawCrop()
  while (getJpegBytes() > maxBytes) {
    if (quality > 0.5) {
      quality = Math.max(0.5, quality - 0.1)
    } else {
      outputWidth = Math.max(1, Math.floor(outputWidth * 0.85))
      outputHeight = Math.max(1, Math.floor(outputHeight * 0.85))
      canvas.width = outputWidth
      canvas.height = outputHeight
      quality = 0.82
    }
    drawCrop()
  }
  return dataUrl
}

function createDmisScript(data: DmisData) {
  const payload = JSON.stringify(data)
  return `(function () {
  const data = ${payload};
  function setInput(name, val) {
    if (!val) return;
    const el = document.querySelector('[name="' + name + '"]');
    if (!el) return;
    el.value = val;
    ['input', 'change', 'blur'].forEach(function (type) { el.dispatchEvent(new Event(type, { bubbles: true })); });
  }
  function clickRadio(name, val) {
    if (!val) return;
    const radios = Array.from(document.querySelectorAll('input[type="radio"]'));
    const normalized = String(val).trim().toLowerCase();
    const el = radios.find(function (item) {
      if (item.name !== name) return false;
      if (item.value === String(val)) return true;
      return Array.from(item.labels || []).some(function (label) {
        return label.textContent.trim().toLowerCase() === normalized;
      });
    });
    if (el) {
      el.checked = true;
      el.click();
      el.dispatchEvent(new Event('change', { bubbles: true }));
      if (window.jQuery) window.jQuery(el).prop('checked', true).trigger('click').trigger('change');
    }
  }
  function clickCheckboxes(name, values) {
    if (!Array.isArray(values) || !values.length) return;
    const selected = values.map(function (value) { return String(value).trim().toLowerCase(); });
    document.querySelectorAll('input[type="checkbox"]').forEach(function (el) {
      if (el.name === name && selected.indexOf(String(el.value).trim().toLowerCase()) !== -1 && !el.checked) el.click();
    });
  }
  function setChosenByValue(name, val) {
    if (!val) return;
    const sel = document.querySelector('select[name="' + name + '"]');
    if (!sel) return;
    const option = Array.from(sel.options).find(function (item) { return item.value === val; });
    if (!option) return;
    sel.value = option.value;
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    if (window.jQuery) window.jQuery(sel).trigger('chosen:updated').trigger('change');
  }
  function setChosenByText(name, text) {
    if (!text) return;
    const sel = document.querySelector('select[name="' + name + '"]');
    if (!sel) return;
    const option = Array.from(sel.options).find(function (item) { return item.text.trim().toLowerCase() === text.trim().toLowerCase(); });
    if (!option) return;
    sel.value = option.value;
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    if (window.jQuery) window.jQuery(sel).trigger('chosen:updated').trigger('change');
  }
  function normalizeLocation(text) {
    return String(text || '')
      .toUpperCase()
      .replace(/\\bSUB[\\s-]*COUNTY\\b/g, ' ')
      .replace(/\\bS\\/C\\b/g, ' ')
      .replace(/\\bTOWN\\s+COUNCIL\\b/g, ' ')
      .replace(/\\bT\\/C\\b/g, ' ')
      .replace(/\\bMUNICIPALITY\\b/g, ' ')
      .replace(/\\bDIVISION\\b/g, ' ')
      .replace(/\\bCOUNTY\\b/g, ' ')
      .replace(/\\bPARISH\\b/g, ' ')
      .replace(/\\bVILLAGE\\b/g, ' ')
      .replace(/\\bCELL\\b/g, ' ')
      .replace(/\\bWARD\\b/g, ' ')
      .replace(/[^A-Z0-9]+/g, ' ')
      .trim()
      .replace(/\\s+/g, ' ');
  }
  async function waitAndSelectChosen(selectName, rawTargetText, timeoutMs = 10000) {
    if (!rawTargetText || !String(rawTargetText).trim()) return true;
    const target = normalizeLocation(rawTargetText);
    if (!target) return true;
    const startedAt = Date.now();
    while (Date.now() - startedAt < timeoutMs) {
      const sel = document.querySelector('select[name="' + selectName + '"]');
      if (sel && sel.options.length > 1) {
        const options = Array.from(sel.options).map(function (option) {
          return { option: option, normalized: normalizeLocation(option.text) };
        }).filter(function (item) { return item.normalized; });
        let match = options.find(function (item) { return item.normalized === target; });
        if (!match) {
          match = options.find(function (item) {
            return (' ' + item.normalized + ' ').indexOf(' ' + target + ' ') !== -1
              || (' ' + target + ' ').indexOf(' ' + item.normalized + ' ') !== -1;
          });
        }
        if (!match) return false;
        sel.value = match.option.value;
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        if (window.jQuery) window.jQuery(sel).trigger('chosen:updated').trigger('change');
        return true;
      }
      await new Promise(function (resolve) { setTimeout(resolve, 300); });
    }
    return false;
  }
  async function selectCascadeAsync() {
    const levels = [
      ['district_id', data.district],
      ['county_id', data.county],
      ['subcounty_id', data.subCounty],
      ['parish_id', data.parish],
      ['r_fld[village_id]', data.village]
    ];
    for (const level of levels) {
      if (!await waitAndSelectChosen(level[0], level[1])) return false;
    }
    return true;
  }
  function showCompletionToast() {
    const toast = document.createElement('div');
    toast.textContent = 'DMIS Beneficiary Form Auto-Filled!';
    toast.style.cssText = 'position:fixed;z-index:2147483647;top:20px;right:20px;padding:14px 20px;background:#15803d;color:white;border-radius:10px;font:600 14px system-ui;box-shadow:0 8px 30px #0003';
    document.body.appendChild(toast);
    setTimeout(function () { toast.remove(); }, 4200);
  }
  function attachPhotoToFileInput(base64DataUrl) {
    if (!base64DataUrl) return;
    try {
      const fileInput = document.querySelector('input[type="file"][name="documents[passport_photograph][disability]"]');
      if (!fileInput) return;
      const parts = base64DataUrl.split(',');
      const mime = (parts[0].match(/:(.*?);/) || [])[1] || 'image/jpeg';
      const binary = atob(parts[1]);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      const file = new File([bytes], 'beneficiary-portrait.jpg', { type: mime });
      const transfer = new DataTransfer();
      transfer.items.add(file);
      fileInput.files = transfer.files;
      fileInput.dispatchEvent(new Event('change', { bubbles: true }));
    } catch (error) { console.warn('DMIS photo attachment was skipped.', error); }
  }
  setChosenByValue('r_fld[stp_financial_year_id]', data.financialYear);
  setChosenByValue('r_fld[stp_quarter_id]', data.quarter);
  setInput('r_fld[surname]', data.surname);
  setInput('r_fld[given_name]', data.givenName);
  setInput('r_fld[other_name]', data.otherNames);
  clickRadio('r_fld[caretaking]', data.caretaking);
  clickRadio('pwd_when_born', data.knowWhenBorn);
  clickRadio('r_fld[services]', '0');
  clickRadio('r_fld[support]', '1');
  clickRadio('r_fld[disability_type_id]', data.disabilityTypeId);
  if (data.disabilityTypeId) {
    setTimeout(function () {
      clickCheckboxes('pwd_disability_cause[stp_disability_cause_id][]', data.disabilityCauses);
      clickRadio('r_fld[disability_severity_id]', data.disabilitySeverityId);
      setInput('r_fld[limitation]', data.functionalLimitation);
      setInput('r_fld[other_disability]', data.otherDisability);
    }, 1500);
  }
  setTimeout(function () {
    setInput('r_fld[dob]', data.dateOfBirth);
    clickRadio('r_fld[sex]', data.sex);
    setInput('r_fld[nin]', data.nin);
    setInput('contact_info[pri_telephone]', data.primaryPhone);
    setInput('contact_info[sec_telephone]', data.secondaryPhone);
    setInput('contact_info[email]', data.email);
    setInput('contact_info[po_box]', data.poBox);
    setInput('r_fld[address]', data.address);
    setChosenByText('r_fld[education_level_id]', data.educationLevel);
    setInput('r_fld[education_comment]', data.educationComment);
    setInput('r_fld[household_size]', data.householdSize);
    clickRadio('r_fld[lives_in_slums]', data.livesInSlums);
    clickRadio('r_fld[hiv_status]', data.hivStatus);
    clickRadio('r_fld[is_single_parent]', data.isSingleParent);
    attachPhotoToFileInput(data.croppedPhoto);
  }, 500);
  Promise.all([
    selectCascadeAsync(),
    new Promise(function (resolve) { setTimeout(resolve, 4000); })
  ]).then(showCompletionToast);
})();`
}

export default function App() {
  const [apiKey, setApiKey] = useState(() => localStorage.getItem('gemini_api_key') ?? '')
  const [theme, setTheme] = useState<'light' | 'dark'>('light')
  const [draggingFiles, setDraggingFiles] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [keyDraft, setKeyDraft] = useState(apiKey)
  const [files, setFiles] = useState<QueueFile[]>([])
  const [targetName, setTargetName] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [fields, setFields] = useState<ExtractedFields>(emptyFields)
  const [faceCrop, setFaceCrop] = useState<FaceCrop | null>(null)
  const [photo, setPhoto] = useState('')
  const [reviewing, setReviewing] = useState(false)
  const [script, setScript] = useState('')
  const [scriptData, setScriptData] = useState<DmisData | null>(null)
  const [financialYear, setFinancialYear] = useState('8')
  const [quarter, setQuarter] = useState('2')
  const [caretaking, setCaretaking] = useState('1')
  const [copied, setCopied] = useState(false)
  const [adjustCrop, setAdjustCrop] = useState(false)
  const [cropDraft, setCropDraft] = useState<FaceCrop | null>(null)
  const [tab, setTab] = useState<'documents' | 'review' | 'chat' | 'autofill'>('documents')
  const [section, setSection] = useState(0)
  const [viewing, setViewing] = useState<QueueFile | null>(null)
  const [chat, setChat] = useState<{ role: 'user' | 'model'; text: string }[]>([])
  const [chatDraft, setChatDraft] = useState('')
  const [chatLoading, setChatLoading] = useState(false)
  const [chatError, setChatError] = useState('')
  const chatSession = useRef(0)
  const cameraRef = useRef<HTMLInputElement>(null)
  const uploadRef = useRef<HTMLInputElement>(null)
  const portraitRef = useRef<HTMLInputElement>(null)

  const bookmarklet = useMemo(() => script ? `javascript:${encodeURIComponent(script)}` : '', [script])
  const imageFiles = useMemo(() => files.filter((file) => file.preview), [files])
  const foundCount = Object.values(fields).filter((value) => Array.isArray(value) ? value.length > 0 : Boolean(value)).length

  // A prepared script is out of date once anything it contains changes.
  useEffect(() => {
    setScript('')
    setScriptData(null)
    setTab((current) => current === 'autofill' ? 'review' : current)
  }, [fields, photo, financialYear, quarter, caretaking])

  useEffect(() => { window.scrollTo(0, 0) }, [tab])

  useEffect(() => {
    if (!viewing) return
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') setViewing(null) }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [viewing])

  function displayName(item: QueueFile) {
    const base = item.file.name.replace(/\.[^.]+$/, '')
    const generated = /^(img|pxl|dsc|scan|image|screenshot|whatsapp|camscanner)?[\s_\-.()]*\d{5,}/i.test(base) || /^(image|whatsapp image)/i.test(base)
    if (!generated) return item.file.name
    const sameKind = files.filter((file) => Boolean(file.preview) === Boolean(item.preview))
    return `${item.preview ? 'Photo' : 'PDF'} ${sameKind.indexOf(item) + 1}`
  }

  function openFile(item: QueueFile) {
    if (item.preview) { setViewing(item); return }
    const url = URL.createObjectURL(item.file)
    window.open(url, '_blank')
    window.setTimeout(() => URL.revokeObjectURL(url), 60000)
  }

  async function addFiles(event: ChangeEvent<HTMLInputElement>) {
    const selected = Array.from(event.target.files ?? [])
    event.target.value = ''
    if (!selected.length) return
    try {
      const prepared = await Promise.all(selected.map(async (file): Promise<QueueFile> => {
        if (file.type.startsWith('image/')) {
          const compressed = await compressImage(file)
          return { id: crypto.randomUUID(), file, mimeType: 'image/jpeg', base64: compressed.base64, preview: compressed.dataUrl }
        }
        if (file.type === 'application/pdf') {
          return { id: crypto.randomUUID(), file, mimeType: file.type, base64: bytesToBase64(await file.arrayBuffer()) }
        }
        throw new Error(`"${file.name}" is not a supported image or PDF.`)
      }))
      setFiles((current) => [...current, ...prepared])
      setError('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The selected file could not be prepared.')
    }
  }

  function handleDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault()
    setDraggingFiles(false)
    if (!uploadRef.current || !event.dataTransfer.files.length) return
    const transfer = new DataTransfer()
    Array.from(event.dataTransfer.files).forEach((file) => transfer.items.add(file))
    uploadRef.current.files = transfer.files
    uploadRef.current.dispatchEvent(new Event('change', { bubbles: true }))
  }

  async function runScan() {
    if (!files.length) { setError('Please take a photo or upload at least one ID image or PDF.'); return }
    if (!apiKey.trim()) { setError('Please enter your Gemini API key in Settings before scanning.'); setSettingsOpen(true); setKeyDraft(apiKey); return }
    setLoading(true)
    setError('')
    try {
      const ai = new GoogleGenAI({ apiKey: apiKey.trim() })
      const contentParts = [
        { text: `${promptText}\nFor faceCrop.imageIndex, count only uploaded image files in their attachment order; ignore PDFs. Index 0 is the first uploaded image.\nTarget Person Name: ${targetName.trim() || 'Not specified'}` },
        ...files.map(({ mimeType, base64 }) => ({ inlineData: { mimeType, data: base64 } })),
      ]
      const result = await ai.models.generateContent({
        model: 'gemini-3.5-flash-lite',
        contents: [{ role: 'user', parts: contentParts }],
        config: { responseMimeType: 'application/json', responseSchema },
      })
      const text = result.text
      if (!text) throw new Error('Gemini returned an empty response. Please try again with a clearer image.')
      const parsed = JSON.parse(text) as ExtractedFields & { faceCrop: FaceCrop }
      const { faceCrop: parsedFaceCrop, ...extractedFields } = parsed
      const nextFields = { ...emptyFields, ...extractedFields }
      setFields(nextFields)
      chatSession.current += 1
      setChat([])
      setChatError('')
      setChatLoading(false)
      setFaceCrop(parsedFaceCrop ?? null)
      setCropDraft(parsedFaceCrop ?? null)
      let nextPhoto = ''
      const crop = parsedFaceCrop
      if (crop && Number.isInteger(crop.imageIndex) && crop.imageIndex >= 0 && crop.imageIndex < imageFiles.length
        && crop.xmin >= 0 && crop.ymin >= 0 && crop.xmax <= 1000 && crop.ymax <= 1000
        && crop.xmax > crop.xmin && crop.ymax > crop.ymin && imageFiles[crop.imageIndex].preview) {
        nextPhoto = await cropPortrait(imageFiles[crop.imageIndex].preview!, crop)
      }
      setPhoto(nextPhoto)
      if (!Object.values(nextFields).some(Boolean)) {
        setError('We couldn’t read any fields from these documents. Try a sharper, well-lit photo with the full ID in frame, or enter details manually.')
      } else {
        setReviewing(true)
        setSection(0)
        setTab('review')
      }
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause)
      setError(message || 'The scan could not be completed. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  // Advisory only: the chat never changes the record.
  async function askAi(question: string) {
    const text = question.trim()
    if (!text || chatLoading) return
    if (!apiKey.trim()) { setKeyDraft(apiKey); setSettingsOpen(true); return }
    const session = chatSession.current
    const history = [...chat, { role: 'user' as const, text }]
    setChat(history)
    setChatDraft('')
    setChatError('')
    setChatLoading(true)
    try {
      const ai = new GoogleGenAI({ apiKey: apiKey.trim() })
      const context = [
        { text: `Current record, which the user may have edited:\n${JSON.stringify(fields)}\nTarget person: ${targetName.trim() || 'Not specified'}` },
        ...files.map(({ mimeType, base64 }) => ({ inlineData: { mimeType, data: base64 } })),
      ]
      const result = await ai.models.generateContent({
        model: 'gemini-3.5-flash-lite',
        contents: [{ role: 'user', parts: context }, ...history.map((message) => ({ role: message.role, parts: [{ text: message.text }] }))],
        config: { systemInstruction: 'You help a district officer check values extracted from identity documents. Compare the record with the attached documents. For each point, say which document supports it and quote what you read. Say clearly when something is unreadable, absent, ambiguous or possibly wrong. Never guess. You cannot see the reasoning of the earlier extraction, so describe what the documents show now. You cannot change the record. Answer briefly in plain text.' },
      })
      if (session !== chatSession.current) return
      if (!result.text) throw new Error('No answer was returned. Please try again.')
      setChat([...history, { role: 'model', text: result.text }])
    } catch (cause) {
      if (session !== chatSession.current) return
      setChat(chat)
      setChatDraft(text)
      setChatError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      if (session === chatSession.current) setChatLoading(false)
    }
  }

  function updateField(key: keyof ExtractedFields, value: string) {
    if (key === 'disabilityCauses') {
      setFields((current) => ({
        ...current,
        disabilityCauses: value.split(',').map((cause) => cause.trim()).filter(Boolean),
      }))
      return
    }
    setFields((current) => ({ ...current, [key]: value }))
  }

  async function setManualPortrait(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    try {
      const compressed = await compressImage(file)
      setPhoto(compressed.dataUrl)
      setError('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The portrait photo could not be loaded.')
    }
  }

  async function applyCrop() {
    if (!cropDraft || cropDraft.imageIndex < 0 || cropDraft.imageIndex >= imageFiles.length || !imageFiles[cropDraft.imageIndex].preview) return
    try {
      setPhoto(await cropPortrait(imageFiles[cropDraft.imageIndex].preview!, cropDraft))
      setFaceCrop(cropDraft)
      setAdjustCrop(false)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not adjust the portrait crop.')
    }
  }

  function approve() {
    const data: DmisData = {
      ...fields, financialYear, quarter, caretaking, knowWhenBorn: fields.dateOfBirth ? '1' : '0', croppedPhoto: photo,
    }
    setScriptData(data)
    setScript(createDmisScript(data))
    setCopied(false)
    setTab('autofill')
  }

  async function copyScript() {
    if (!script) return
    try {
      await navigator.clipboard.writeText(script)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2200)
    } catch {
      setError('Clipboard access was blocked. Select and copy the script manually.')
    }
  }

  const sectionTitles = ['Details', 'Contact', 'Location', 'Education', 'Disability', 'Functional', 'Registration']

  // Same visibility rule as before: empty optional fields are not shown.
  function visibleFields(index: number) {
    return (fieldGroups[index]?.fields ?? []).filter(({ key, optionalWhenMissing }) => {
      const value = fields[key]
      const hasValue = Array.isArray(value) ? value.length > 0 : Boolean(value)
      return !(optionalWhenMissing && !hasValue && !(key === 'otherDisability' && fields.disabilityTypeId === '10'))
    })
  }
  const missingIn = (index: number) => visibleFields(index).filter(({ key }) => {
    const value = fields[key]
    return Array.isArray(value) ? !value.length : !value
  }).length
  const missingTotal = fieldGroups.reduce((total, _, index) => total + missingIn(index), 0)
  const fullName = [fields.givenName, fields.otherNames, fields.surname].filter(Boolean).join(' ')

  const fileGrid = (removable: boolean) => <ul className="file-grid">{files.map((item) => <li key={item.id}>
    <button className="file-preview" onClick={() => openFile(item)} aria-label={`Open ${displayName(item)}`}>
      {item.preview ? <img src={item.preview} alt="" /> : <span className="pdf-preview"><FileText size={30} />PDF</span>}
    </button>
    <div className="file-meta">
      <span title={item.file.name}>{displayName(item)}</span>
      <small>{(item.file.size / 1024 / 1024).toFixed(1)} MB</small>
      {removable && <button className="icon-button" aria-label={`Remove ${item.file.name}`} onClick={() => setFiles((current) => current.filter((file) => file.id !== item.id))}><X size={16} /></button>}
    </div>
  </li>)}</ul>

  const errorBanner = error && <div className="error-banner" role="alert"><span>{error}</span><button className="icon-button" aria-label="Dismiss error" onClick={() => setError('')}><X size={17} /></button></div>

  return (
    <div className="app-shell" data-theme={theme}>
      <header className="topbar">
        <div className="bar">
          <span className="brand">DMIS Scan</span>
          <div className="topbar-actions">
            <button className="icon-button" aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`} onClick={() => setTheme((current) => current === 'light' ? 'dark' : 'light')}>
              {theme === 'light' ? <Moon size={18} /> : <Sun size={18} />}
            </button>
            <button className="settings-button" onClick={() => { setKeyDraft(apiKey); setSettingsOpen(true) }}>
              <Settings size={17} />{apiKey ? 'API key saved' : 'Set API key'}
            </button>
          </div>
        </div>
        <nav className="bar tabs" aria-label="Registration steps">
          <button aria-current={tab === 'documents' ? 'page' : undefined} onClick={() => setTab('documents')}>Documents{files.length > 0 && <b>{files.length}</b>}</button>
          <button aria-current={tab === 'review' ? 'page' : undefined} disabled={!reviewing} onClick={() => setTab('review')}>Review{reviewing && missingTotal > 0 && <b>{missingTotal}</b>}</button>
          <button aria-current={tab === 'chat' ? 'page' : undefined} disabled={!reviewing} onClick={() => setTab('chat')}>Ask AI</button>
          <button aria-current={tab === 'autofill' ? 'page' : undefined} disabled={!script} onClick={() => setTab('autofill')}>Autofill</button>
        </nav>
      </header>

      <main className="main-content">
        {errorBanner}

        {tab === 'documents' && <section className={`narrow ${draggingFiles ? 'drag-active' : ''}`} onDragEnter={(event) => { event.preventDefault(); setDraggingFiles(true) }} onDragOver={(event) => event.preventDefault()} onDragLeave={(event) => { if (event.currentTarget === event.target) setDraggingFiles(false) }} onDrop={handleDrop}>
          <h1>Add identity documents</h1>
          <p className="hint">Both sides of the ID, plus any supporting PDF. JPG, PNG or PDF.</p>
          <div className="actions">
            <button className="button primary" onClick={() => cameraRef.current?.click()}><Camera size={18} />Take photos</button>
            <button className="button" onClick={() => uploadRef.current?.click()}><Upload size={18} />Choose files</button>
          </div>
          <input ref={cameraRef} className="visually-hidden" type="file" accept="image/*" capture="environment" multiple onChange={addFiles} />
          <input ref={uploadRef} className="visually-hidden" type="file" accept="image/*,application/pdf" multiple onChange={addFiles} />

          {files.length > 0 && <>
            <div className="row-heading"><h2>Documents ({files.length})</h2><button className="link-button" onClick={() => setFiles([])}>Remove all</button></div>
            {fileGrid(true)}
          </>}

          <label className="field target-field"><span>Beneficiary name (optional)</span>
            <input id="target-name" value={targetName} onChange={(event) => setTargetName(event.target.value)} placeholder="e.g. Amina Nakato" />
            <small>Use this when a document lists several people.</small>
          </label>

          <button className="button primary wide" onClick={runScan} disabled={loading}>
            {loading ? <><LoaderCircle className="spin" size={18} />Reading documents…</> : 'Extract details'}
          </button>
          <p className="hint" role="status">{loading ? 'Keep this screen open.' : 'Documents are sent to Google Gemini to extract details.'}</p>
        </section>}

        {tab === 'review' && <section>
          <div className="record-head">
            <div className="portrait">{photo ? <img src={photo} alt="Cropped ID portrait" /> : <UserRound size={30} />}</div>
            <div>
              <h1>{fullName || 'Name not found'}</h1>
              <p className="hint">NIN: {fields.nin || 'not found'} · {foundCount} of {totalFieldCount} fields found</p>
              <div className="portrait-actions">
                <button className="link-button" onClick={() => portraitRef.current?.click()}>{photo ? 'Replace photo' : 'Upload photo'}</button>
                {faceCrop && imageFiles[faceCrop.imageIndex]?.preview && <button className="link-button" onClick={() => { setCropDraft({ ...faceCrop }); setAdjustCrop((value) => !value) }}>Adjust crop</button>}
                {photo && <a className="link-button" href={photo} download="beneficiary-portrait.jpg">Download</a>}
                {photo && <button className="link-button danger" onClick={() => setPhoto('')}>Clear</button>}
              </div>
              <input ref={portraitRef} className="visually-hidden" type="file" accept="image/*" onChange={setManualPortrait} />
            </div>
          </div>
          {adjustCrop && cropDraft && imageFiles[cropDraft.imageIndex]?.preview && <div className="crop-adjust">{([
            ['xmin', 'Left edge'], ['ymin', 'Top edge'], ['xmax', 'Right edge'], ['ymax', 'Bottom edge'],
          ] as const).map(([key, label]) => <label key={key}><span>{label}</span><input type="range" min="0" max="1000" value={cropDraft[key]} onChange={(event) => setCropDraft((current) => current ? { ...current, [key]: Number(event.target.value) } : current)} /></label>)}<button className="button primary" onClick={applyCrop}>Apply crop</button></div>}

          <div className="review-layout">
            <aside className="sources">
              <h2>Source documents</h2>
              {files.length ? fileGrid(false) : <p className="hint">No documents attached.</p>}
            </aside>
            <div className="review-form">
              <div className="section-tabs" role="group" aria-label="Record sections">{sectionTitles.map((title, index) => <button key={title} aria-pressed={section === index} onClick={() => setSection(index)}>{title}{index < fieldGroups.length && missingIn(index) > 0 && <b>{missingIn(index)}</b>}</button>)}</div>

              {section < fieldGroups.length ? <div className="fields-grid">{visibleFields(section).map(({ key, label, type }) => {
                const value = fields[key]
                const hasValue = Array.isArray(value) ? value.length > 0 : Boolean(value)
                return <label className={`field ${hasValue ? '' : 'missing'}`} key={key}>
                  <span>{label}{!hasValue && <em>Missing</em>}</span>
                  {key === 'sex' ? <select value={fields.sex} onChange={(event) => updateField('sex', event.target.value)}><option value="">Select</option><option value="Male">Male</option><option value="Female">Female</option></select>
                    : key === 'disabilityTypeId' ? <select value={fields.disabilityTypeId} onChange={(event) => updateField(key, event.target.value)}><option value="">Select</option>{disabilityTypeOptions.map(({ value: id, label }) => <option value={id} key={id}>{label}</option>)}</select>
                      : key === 'disabilitySeverityId' ? <select value={fields.disabilitySeverityId} onChange={(event) => updateField(key, event.target.value)}><option value="">Select</option><option value="1">1</option><option value="2">2</option><option value="3">3</option></select>
                        : key === 'disabilityCauses' ? <textarea defaultValue={fields.disabilityCauses.join(', ')} onChange={(event) => updateField(key, event.target.value)} />
                          : <input type={type ?? 'text'} value={Array.isArray(value) ? value.join(', ') : value} onChange={(event) => updateField(key, event.target.value)} />}
                </label>
              })}</div> : <div className="fields-grid">
                <label className="field"><span>Financial year</span><select value={financialYear} onChange={(event) => setFinancialYear(event.target.value)}><option value="8">FY2026/2027</option><option value="7">FY2025/2026</option><option value="6">FY/2024/2025</option></select></label>
                <label className="field"><span>Quarter</span><select value={quarter} onChange={(event) => setQuarter(event.target.value)}><option value="1">Quarter 1</option><option value="2">Quarter 2</option><option value="3">Quarter 3</option><option value="4">Quarter 4</option></select></label>
                <label className="field"><span>Beneficiary / caretaker status</span><select value={caretaking} onChange={(event) => setCaretaking(event.target.value)}><option value="1">Beneficiary</option><option value="3">Beneficiary with Caretaker</option><option value="2">Is Caretaker who is Not a Beneficiary</option><option value="4">Is Caretaker who is a Beneficiary</option></select></label>
                <div className="field"><span>Know when born?</span><p>{fields.dateOfBirth ? 'Yes, date of birth provided' : 'No, date of birth not provided'}</p></div>
              </div>}

              <div className="section-nav">
                <button className="button" disabled={section === 0} onClick={() => setSection(section - 1)}>Previous</button>
                {section < sectionTitles.length - 1
                  ? <button className="button primary" onClick={() => setSection(section + 1)}>Next</button>
                  : <button className="button primary" onClick={approve}>Approve and create script</button>}
              </div>
            </div>
          </div>
        </section>}

        {tab === 'chat' && <section className="narrow">
          <h1>Check the AI's work</h1>
          <p className="hint">Your documents and the current record are sent to Gemini with each question. Answers can be wrong, so confirm them against the documents. The record is not changed.</p>
          {files.length > 0 ? <div className="chat-sources">{files.map((item) => <button className="button" key={item.id} onClick={() => openFile(item)}>{displayName(item)}</button>)}</div> : <p className="hint">No documents attached. Answers will use the record only.</p>}
          <div className="chat-log" role="log" aria-live="polite">
            {chat.map((message, index) => <div className={`message ${message.role}`} key={index}><small>{message.role === 'user' ? 'You' : 'AI'}</small><p>{message.text}</p></div>)}
            {chatLoading && <p className="hint">Checking the documents…</p>}
          </div>
          {chat.length === 0 && <div className="suggestions">{['Which values are you least sure about?', 'Check the names, NIN and date of birth.', 'What supports the disability type?', 'Why are some fields missing?'].map((question) => <button className="button" key={question} disabled={chatLoading} onClick={() => askAi(question)}>{question}</button>)}</div>}
          {chatError && <div className="error-banner" role="alert"><span>{chatError}</span></div>}
          <form className="chat-form" onSubmit={(event) => { event.preventDefault(); void askAi(chatDraft) }}>
            <input aria-label="Your question" placeholder="Ask about a value" value={chatDraft} onChange={(event) => setChatDraft(event.target.value)} />
            <button className="button primary" disabled={chatLoading || !chatDraft.trim()}>Send</button>
          </form>
        </section>}

        {tab === 'autofill' && script && <section className="narrow">
          <h1>Autofill on DMIS</h1>
          <p className="hint">{scriptData?.givenName || scriptData?.surname ? `${scriptData.givenName} ${scriptData.surname}`.trim() : 'Beneficiary'} · Nothing is submitted until you submit on DMIS.</p>
          <ol className="steps">
            <li>Copy the script, or drag the bookmarklet to your bookmarks bar.</li>
            <li>Open the beneficiary form on dmis.mglsd.go.ug.</li>
            <li>Run it, check every field, then submit.</li>
          </ol>
          <div className="actions">
            <button className="button primary" onClick={copyScript}>{copied ? <Check size={18} /> : <Clipboard size={18} />}{copied ? 'Copied' : 'Copy script'}</button>
            <a className="button" href="https://dmis.mglsd.go.ug" target="_blank" rel="noreferrer">Open DMIS</a>
            <a className="button bookmarklet" ref={(link) => { link?.setAttribute('href', bookmarklet) }} onClick={(event) => event.preventDefault()} draggable="true"><ArrowDownToLine size={18} />Drag bookmarklet</a>
          </div>
          <details><summary>View script</summary><pre>{script}</pre></details>
        </section>}
      </main>

      {viewing && <div className="modal-backdrop viewer" role="dialog" aria-modal="true" aria-label={displayName(viewing)} onClick={() => setViewing(null)}>
        <button className="button"><X size={18} />Close</button>
        <img src={viewing.preview} alt={displayName(viewing)} />
      </div>}

      {settingsOpen && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setSettingsOpen(false) }}><section className="modal" role="dialog" aria-modal="true" aria-labelledby="settings-title">
        <div className="row-heading"><h2 id="settings-title">Gemini API key</h2><button className="icon-button" aria-label="Close settings" onClick={() => setSettingsOpen(false)}><X size={18} /></button></div>
        <label className="field"><span>API key</span><input id="api-key" type="password" autoComplete="off" value={keyDraft} onChange={(event) => setKeyDraft(event.target.value)} /><small>Saved in this browser and sent only to Google.</small></label>
        <a className="link-button" href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">Get a key</a>
        <div className="section-nav">{apiKey ? <button className="link-button danger" onClick={() => { localStorage.removeItem('gemini_api_key'); setApiKey(''); setKeyDraft(''); setSettingsOpen(false) }}>Remove key</button> : <span />}<button className="button primary" onClick={() => { const clean = keyDraft.trim(); if (!clean) { setError('Please enter a Gemini API key before saving.'); return } localStorage.setItem('gemini_api_key', clean); setApiKey(clean); setSettingsOpen(false); setError('') }}>Save key</button></div>
      </section></div>}
    </div>
  )
}
