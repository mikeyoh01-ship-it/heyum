import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { hash as argon2Hash } from '@node-rs/argon2';
import { closePool, withTransaction } from './client';
import { runMigrations } from './migrate';

export interface SeedSummary {
  categories: number;
  services: number;
  roles: number;
  guides: number;
  exampleCases: number;
  policies: number;
  schedules: number;
  bootstrapAdminCreated: boolean;
}

const ROLES = [
  { code: 'INTAKE_MANAGER', labelKo: '접수 담당자', labelEn: 'Intake Manager' },
  { code: 'TAX_ACCOUNTANT', labelKo: '담당 세무사', labelEn: 'Tax Accountant' },
  { code: 'REVIEWER', labelKo: '검수자', labelEn: 'Reviewer' },
  { code: 'CONTENT_EDITOR', labelKo: '콘텐츠 편집자', labelEn: 'Content Editor' },
  { code: 'OPS_ADMIN', labelKo: '운영 관리자', labelEn: 'Operations Admin' },
  { code: 'SYSTEM_ADMIN', labelKo: '시스템 관리자', labelEn: 'System Admin' },
] as const;

const TAX_CATEGORIES = [
  { code: 'INCOME_TAX', sortOrder: 1, ko: '종합소득세', en: 'Individual income tax', photoId: 8296970 },
  { code: 'VAT', sortOrder: 2, ko: '부가가치세', en: 'Value-added tax (VAT)', photoId: 6694492 },
  { code: 'CORPORATE_TAX', sortOrder: 3, ko: '법인세', en: 'Corporate income tax', photoId: 8062355 },
  { code: 'CAPITAL_GAINS', sortOrder: 4, ko: '양도소득세', en: 'Capital gains tax', photoId: 6964119 },
  { code: 'INHERITANCE_GIFT', sortOrder: 5, ko: '상속·증여세', en: 'Inheritance and gift tax', photoId: 6964365 },
  { code: 'BUSINESS_TAX', sortOrder: 6, ko: '사업자 세무', en: 'Business tax management', photoId: 7247404 },
  { code: 'YEAR_END', sortOrder: 7, ko: '연말정산', en: 'Year-end tax settlement', photoId: 7651738 },
  { code: 'OTHER_TAX', sortOrder: 8, ko: '기타 세무', en: 'Other tax matters', photoId: 33175651 },
] as const;

const SERVICES = [
  {
    code: 'bookkeeping',
    categoryCode: 'BUSINESS_TAX',
    groupCode: 'CORE',
    sortOrder: 1,
    photoId: 8292887,
    altPhotoId: 7289719,
    ko: {
      title: '세무 기장',
      short: '장부·증빙 및 신고 관리',
      summary: '매출·비용·증빙을 정리하고 신고 일정과 장부 관리를 지원합니다.',
      docs: '장부 관리, 증빙 정리, 세목별 신고 검토',
      topics: [
        { title: '장부 및 증빙 관리', body: '매출과 비용을 구분하고 거래 증빙과 장부를 대조합니다.' },
        { title: '신고 일정 관리', body: '사업 유형별 신고 의무와 준비 일정을 점검합니다.' },
      ],
    },
    en: {
      title: 'Bookkeeping',
      short: 'Books, records and filing',
      summary: 'Organize sales, expenses and records; review bookkeeping and filing requirements.',
      docs: 'Books, supporting documents and filing review',
      topics: [
        { title: 'Bookkeeping and records', body: 'Reconcile revenue, expenses and supporting records.' },
        { title: 'Filing schedule', body: 'Review filing obligations and preparation schedules.' },
      ],
    },
  },
  {
    code: 'ecommerce',
    categoryCode: 'BUSINESS_TAX',
    groupCode: 'INDUSTRY',
    sortOrder: 2,
    photoId: 6214474,
    altPhotoId: 7857559,
    ko: {
      title: '쇼핑몰',
      short: '온라인 매출·수수료 정산',
      summary: '스마트스토어·쿠팡·자사몰 등 플랫폼별 매출 정산 및 수수료, 배송비, 반품 자료를 관리합니다.',
      docs: '플랫폼 정산자료, 판매·반품 내역, 매입 증빙',
      topics: [
        { title: '플랫폼별 매출 정산', body: '주문, 취소, 반품, 정산 입금액 및 플랫폼 수수료의 차이를 확인합니다.' },
        { title: '재고 및 비용 관리', body: '상품 매입, 배송비, 광고비, 재고 및 해외 판매 증빙을 검토합니다.' },
      ],
    },
    en: {
      title: 'E-commerce',
      short: 'Marketplace settlements',
      summary: 'Organize marketplace settlements, platform fees, shipping costs and returns.',
      docs: 'Settlement reports, sales, returns and purchase records',
      topics: [
        { title: 'Marketplace reconciliation', body: 'Reconcile orders, cancellations, returns, payouts and fees.' },
        { title: 'Inventory and expenses', body: 'Review purchases, shipping, advertising, inventory and overseas sales.' },
      ],
    },
  },
  {
    code: 'academy',
    categoryCode: 'BUSINESS_TAX',
    groupCode: 'INDUSTRY',
    sortOrder: 3,
    photoId: 8617940,
    altPhotoId: 8923042,
    ko: {
      title: '학원',
      short: '수강료·강사료 관리',
      summary: '수강료 매출, 강사료 및 원천징수, 과세·면세 구분 등 교육업 특성을 검토합니다.',
      docs: '수강료 내역, 강사 계약서, 급여 및 임대료',
      topics: [
        { title: '수강료 및 환불 관리', body: '수강료 결제와 환불 내역을 구분하고 교육용역의 과세 여부를 검토합니다.' },
        { title: '강사료 및 인건비', body: '강사 계약 형태와 지급 자료를 바탕으로 원천징수 의무를 검토합니다.' },
      ],
    },
    en: {
      title: 'Academies',
      short: 'Tuition and instructor fees',
      summary: 'Review tuition revenue, instructor payments, withholding and taxable versus exempt activities.',
      docs: 'Tuition records, instructor contracts, payroll and rent',
      topics: [
        { title: 'Tuition and refunds', body: 'Reconcile tuition and refunds and review tax treatment of educational services.' },
        { title: 'Instructor fees and payroll', body: 'Review withholding obligations based on contracts and payment records.' },
      ],
    },
  },
  {
    code: 'restaurant',
    categoryCode: 'BUSINESS_TAX',
    groupCode: 'INDUSTRY',
    sortOrder: 4,
    photoId: 40025142,
    altPhotoId: 4353572,
    ko: {
      title: '요식업',
      short: '배달앱·식재료·인건비',
      summary: '카드·배달앱 매출, 식재료 매입, 인건비 및 임대료의 증빙을 관리합니다.',
      docs: 'POS 매출, 배달앱 정산, 식재료 매입, 급여',
      topics: [
        { title: '매출 채널별 정산', body: 'POS, 카드, 현금 및 배달앱 매출과 정산 수수료를 대조합니다.' },
        { title: '식재료 및 인건비', body: '매입 증빙, 식재료 재고, 직원 급여 및 임대료를 검토합니다.' },
      ],
    },
    en: {
      title: 'Restaurants',
      short: 'Delivery, ingredients and payroll',
      summary: 'Reconcile card and delivery-app sales, ingredient purchases, payroll and rent.',
      docs: 'POS sales, delivery settlements, ingredient purchases and payroll',
      topics: [
        { title: 'Sales reconciliation', body: 'Reconcile POS, card, cash and delivery-platform sales and fees.' },
        { title: 'Ingredients and payroll', body: 'Review purchase evidence, inventory, payroll and rent.' },
      ],
    },
  },
  {
    code: 'startup',
    categoryCode: 'BUSINESS_TAX',
    groupCode: 'INDUSTRY',
    sortOrder: 5,
    photoId: 5257759,
    altPhotoId: 7550303,
    ko: {
      title: '스타트업',
      short: '투자·법인세·연구개발비',
      summary: '창업 단계의 장부 관리, 법인세, 인건비, 연구개발비 및 공제 가능성을 검토합니다.',
      docs: '법인 자료, 투자 계약, 인건비, 연구개발 증빙',
      topics: [
        { title: '투자 및 자금 관리', body: '투자 계약, 자본금 변동 및 사업비 지출 자료를 정리합니다.' },
        { title: '연구개발 및 고용', body: '연구개발비와 고용 관련 증빙을 확인하고 공제 적용 가능성을 검토합니다.' },
      ],
    },
    en: {
      title: 'Startups',
      short: 'Investment, tax and R&D',
      summary: 'Review startup bookkeeping, corporate tax, payroll, R&D expenses and potential credits.',
      docs: 'Corporate records, investment agreements, payroll and R&D records',
      topics: [
        { title: 'Investment and funding', body: 'Organize investment agreements, equity changes and expenditures.' },
        { title: 'R&D and employment', body: 'Review R&D and employment records for potential credits.' },
      ],
    },
  },
  {
    code: 'creator',
    categoryCode: 'BUSINESS_TAX',
    groupCode: 'INDUSTRY',
    sortOrder: 6,
    photoId: 2041396,
    altPhotoId: 2608519,
    ko: {
      title: '크리에이터',
      short: '광고·협찬·플랫폼 수익',
      summary: '플랫폼 정산, 광고·협찬·후원 수입, 해외 지급 및 제작비를 검토합니다.',
      docs: '플랫폼 지급내역, 계약서, 제작비 증빙',
      topics: [
        { title: '플랫폼 수익 관리', body: '광고, 협찬, 후원, 해외 플랫폼 지급액 및 정산 차이를 확인합니다.' },
        { title: '콘텐츠 제작 비용', body: '촬영 장비, 편집 외주 및 업무 관련 비용의 증빙을 점검합니다.' },
      ],
    },
    en: {
      title: 'Creators',
      short: 'Advertising and platform income',
      summary: 'Review platform payments, advertising, sponsorships, overseas income and production costs.',
      docs: 'Payment statements, contracts and production expenses',
      topics: [
        { title: 'Platform income', body: 'Review advertising, sponsorship, donations and overseas platform payouts.' },
        { title: 'Production expenses', body: 'Review evidence for equipment, editing and business expenses.' },
      ],
    },
  },
  {
    code: 'consulting',
    categoryCode: 'INHERITANCE_GIFT',
    groupCode: 'OTHER',
    sortOrder: 7,
    photoId: 8441778,
    altPhotoId: 7979588,
    ko: {
      title: '컨설팅',
      short: '상속·증여·양도 상담',
      summary: '상속·증여·양도 및 사업 구조에 관한 개별 세무 이슈를 검토합니다.',
      docs: '재산 및 계약 자료, 거래 시점, 기존 신고자료',
      topics: [
        { title: '재산 이전 검토', body: '재산의 종류, 거래 시점과 관계를 정리하여 상담합니다.' },
        { title: '사업 구조 검토', body: '사업 운영 방식과 거래 구조에 따른 세무 쟁점을 확인합니다.' },
      ],
    },
    en: {
      title: 'Tax consulting',
      short: 'Inheritance, gifts and asset sales',
      summary: 'Review individual tax issues involving inheritance, gifts, asset sales and business structure.',
      docs: 'Asset and contract records, transaction dates and prior returns',
      topics: [
        { title: 'Asset transfers', body: 'Review asset type, transaction timing and relationships.' },
        { title: 'Business structure', body: 'Identify tax issues arising from business and transaction structures.' },
      ],
    },
  },
  {
    code: 'correction-claim',
    categoryCode: 'OTHER_TAX',
    groupCode: 'OTHER',
    sortOrder: 8,
    photoId: 8962448,
    altPhotoId: 8297220,
    ko: {
      title: '경정청구(더 낸 세금)',
      short: '공제 누락 및 신고 검토',
      summary: '기존 신고 내역과 공제 누락 여부를 검토하여 경정청구 가능성을 상담합니다. 환급 여부는 개별 검토가 필요합니다.',
      docs: '기존 신고서, 납부 내역, 누락 공제 증빙',
      topics: [
        { title: '기존 신고 검토', body: '신고서와 납부내역, 공제 누락 가능성을 확인합니다.' },
        { title: '정정 절차 검토', body: '신청 요건과 기한, 증빙을 전문가와 확인합니다.' },
      ],
    },
    en: {
      title: 'Tax correction claims',
      short: 'Review prior tax returns',
      summary: 'Review prior returns and missed deductions for potential correction claims. Refund eligibility requires individual review.',
      docs: 'Prior returns, payment records and missing deduction evidence',
      topics: [
        { title: 'Prior return review', body: 'Review returns, payments and potentially missed deductions.' },
        { title: 'Correction process', body: 'Review eligibility, deadlines and evidence with a professional.' },
      ],
    },
  },
  {
    code: 'tax-calculator',
    categoryCode: 'OTHER_TAX',
    groupCode: 'OTHER',
    sortOrder: 9,
    photoId: 33175651,
    altPhotoId: 7651738,
    ko: {
      title: '세금 계산기',
      short: '세액 계산 준비 안내',
      summary: '양도·증여·상속 등 세액 계산에 필요한 입력 항목과 검토 절차를 안내합니다. 확정 세액은 전문가 검토가 필요합니다.',
      docs: '취득·양도 금액, 재산 평가, 공제 관련 자료',
      topics: [
        { title: '계산 자료 정리', body: '거래금액, 취득원가, 재산 평가 및 공제 관련 자료를 확인합니다.' },
        { title: '세액 검토 안내', body: '현재 메뉴는 계산 준비 안내이며 자동 세액 계산 기능은 제공하지 않습니다.' },
      ],
    },
    en: {
      title: 'Tax calculation guidance',
      short: 'Tax calculation guidance',
      summary: 'Identify inputs and review steps for capital gains, gift and inheritance tax. Final liabilities require professional review.',
      docs: 'Acquisition and sale values, asset valuations and deduction records',
      topics: [
        { title: 'Calculation inputs', body: 'Identify transaction values, acquisition costs, valuations and deductions.' },
        { title: 'Tax review guidance', body: 'This service provides calculation preparation guidance, not an automated calculator.' },
      ],
    },
  },
] as const;

const EN_GUIDES = [
  {
    title: 'Individual income tax',
    summary: 'Annual reconciliation of taxable personal income, including business and freelance income.',
    targets: ['Sole proprietors and freelancers', 'Individuals with additional business, rental or other income', 'Individuals with financial or pension income subject to aggregate taxation'],
    deadline: 'Generally May 1–31 of the following year; June 30 for qualifying verified-return taxpayers.',
    formula: 'Income less allowable expenses or income-specific deductions → aggregate income → income deductions → progressive tax → credits and prepaid tax.',
    deductions: ['Business expenses and supporting documents', 'Personal, pension and applicable tax credits', 'Bookkeeping and estimated return requirements'],
    documents: ['Withholding certificates and payment statements', 'Sales, purchases and books', 'Business card, bank and deduction records'],
    faqs: [
      ['Does 3.3% withholding finish my tax obligations?', 'Not necessarily. It may be prepaid tax reconciled in the annual return.'],
      ['Do employees need to file?', 'Employees with only fully settled wages generally do not, but other income may require review.'],
      ['What if sales are zero?', 'Review filing obligations and loss recognition.'],
    ],
  },
  {
    title: 'Value-added tax (VAT)',
    summary: 'Tax on value added through supplies of goods and services. Businesses reconcile output VAT and deductible input VAT.',
    targets: ['Suppliers of taxable goods or services', 'General and simplified taxpayers', 'Businesses with taxable and exempt activities'],
    deadline: 'General final returns are typically due July 25 and January 25; corporate interim and simplified taxpayer rules may differ.',
    formula: 'General VAT: taxable supply value × 10% less deductible input VAT and adjustments. Simplified taxpayers use separate rules.',
    deductions: ['Input VAT eligibility', 'Valid invoices and receipts', 'Exemptions, zero rating and taxpayer classification'],
    documents: ['Electronic tax invoices', 'Card, cash receipt and platform sales records', 'Rent, expenses and export documents'],
    faqs: [
      ['Is all input VAT deductible?', 'No. Business purpose, valid evidence and exclusions matter.'],
      ['What if I have no sales?', 'Check whether a nil return is required.'],
      ['What happens on closure?', 'Generally file by the 25th of the following month.'],
    ],
  },
  {
    title: 'Corporate income tax',
    summary: 'Tax on corporate income for a business year; accounting profit may differ from taxable income.',
    targets: ['Domestic for-profit corporations', 'Nonprofits conducting taxable business', 'Foreign corporations with relevant Korean-source income'],
    deadline: 'Generally within three months from the end of the month in which the business year ends. Check interim payments and exceptions.',
    formula: 'Accounting profit → tax adjustments → taxable income → loss offsets → tax base → rates and credits.',
    deductions: ['Business expense deductibility', 'Loss carryforward requirements and limits', 'R&D and employment credit eligibility'],
    documents: ['Financial statements and general ledger', 'Corporate cards, bank and payroll records', 'Asset schedules, contracts and tax adjustments'],
    faqs: [
      ['When does a December-year-end corporation file?', 'Typically by the end of March, subject to exceptions and holidays.'],
      ['Must a loss-making corporation file?', 'Generally yes; loss records are also important.'],
      ['Can personal expenses be deducted?', 'Business purpose and evidence must be reviewed.'],
    ],
  },
  {
    title: 'Capital gains tax',
    summary: 'Tax on gains from disposing of property, real-estate rights and certain shares.',
    targets: ['Sellers of homes, commercial property and land', 'Sellers of real-estate rights', 'Sellers of taxable shares'],
    deadline: 'Real estate: generally within two months after the end of the transfer month for preliminary filing; final returns, when required, in May of the following year.',
    formula: 'Sale price less acquisition cost and allowable expenses → gain → holding-period deduction → basic deduction → tax base and rate.',
    deductions: ['Single-home exemption requirements and exceptions', 'Holding and residence periods and number of homes', 'Eligible acquisition, brokerage and capital expenses'],
    documents: ['Purchase and sale contracts and payment records', 'Property register and cost evidence', 'Residence, ownership and improvement records'],
    faqs: [
      ['Is one home always exempt?', 'No. Household, holding, residence, value and other conditions matter.'],
      ['Are renovation expenses all deductible?', 'Only qualifying expenses supported by evidence.'],
      ['Is the contract date the transfer date?', 'The statutory transfer date, often the settlement date, must be checked.'],
    ],
  },
  {
    title: 'Inheritance and gift tax',
    summary: 'Inheritance tax concerns transfers on death; gift tax concerns gratuitous transfers during life.',
    targets: ['Heirs and legatees', 'Recipients of gifts', 'Parties to family transfers requiring review'],
    deadline: 'Inheritance: generally six months after the end of the month of death (nine months in qualifying overseas cases). Gifts: generally three months after the end of the gift month.',
    formula: 'Asset valuation → applicable liabilities, prior gifts and deductions → taxable base → rates and adjustments.',
    deductions: ['Spouse and other inheritance deductions', 'Relationship and prior gifts', 'Market valuation, debts and succession relief'],
    documents: ['Family and inheritance documents', 'Real estate, financial assets and valuations', 'Debt and prior gift records'],
    faqs: [
      ['Are family transfers always gifts?', 'The actual purpose, consideration and use of funds must be reviewed.'],
      ['Which is better, inheritance or gifting?', 'Compare assets, timing, family circumstances and expected changes.'],
      ['Do gift deductions reset every year?', 'Check relationship-based deductions and aggregation periods.'],
    ],
  },
  {
    title: 'Business tax management',
    summary: 'An overview of tax obligations from starting a business to operating and closing it.',
    targets: ['New and prospective business owners', 'Online sellers and freelancers', 'Employers and businesses considering incorporation'],
    deadline: 'Business registration is generally required within 20 days of commencement; registration before commencement is possible. Other filings follow their own deadlines.',
    formula: 'Choose taxpayer type → record revenue and expenses → maintain evidence → file and pay → review.',
    deductions: ['General, simplified and exempt taxpayer classification', 'Business accounts and bookkeeping', 'Payroll withholding and payment statements'],
    documents: ['Lease and permits', 'Business registration and contracts', 'Monthly sales, expenses and payroll'],
    faqs: [
      ['What about pre-registration costs?', 'Eligibility depends on purpose, timing and evidence.'],
      ['Sole proprietor or corporation?', 'Compare profit, withdrawals, liability and costs.'],
      ['Do I need a business card?', 'Separating personal and business expenses helps recordkeeping; check applicable obligations.'],
    ],
  },
  {
    title: 'Year-end tax settlement',
    summary: 'Reconciliation of income tax withheld from wages against annual tax liability.',
    targets: ['Employees', 'Employees who changed jobs or left employment', 'Employers responsible for wage withholding'],
    deadline: 'Continuing employees generally settle with February wages of the following year; departing employees generally settle in the departure month.',
    formula: 'Gross wages → wage deduction → income deductions → taxable base → tax → credits → final tax less withholding.',
    deductions: ['Dependent eligibility', 'Card and housing deductions', 'Medical, education, donation and pension credits'],
    documents: ['Wage withholding certificate', 'Simplified settlement data and missing evidence', 'Dependent, housing and prior employment records'],
    faqs: [
      ['Is everything in simplified data deductible?', 'No. Eligibility is separate from availability.'],
      ['What if I changed jobs?', 'Obtain prior employer withholding records and check combined settlement.'],
      ['What if I missed a deduction?', 'Review annual filing or correction claim procedures.'],
    ],
  },
  {
    title: 'Other tax matters',
    summary: 'Withholding, local taxes, corrections, late filings and tax notices.',
    targets: ['Withholding agents', 'Local and property tax taxpayers', 'People with filing errors or tax notices'],
    deadline: 'Deadlines depend on the tax and procedure. Check the notice, statutory deadline and receipt date.',
    formula: 'Identify tax and period → review facts and evidence → choose filing, payment or correction procedure → verify outcome.',
    deductions: ['Withholding and payment statement duties', 'Amended, late and correction claims', 'National versus local jurisdiction and appeal deadlines'],
    documents: ['Returns, receipts and notices', 'Contracts and transaction evidence', 'Tax authority correspondence and receipt dates'],
    faqs: [
      ['What if I missed a filing?', 'Review late filing and penalties.'],
      ['What if I paid too much?', 'Check correction claim eligibility and deadlines.'],
      ['Are local taxes on HomeTax?', 'Use Wetax or the relevant local authority.'],
    ],
  },
] as const;

const EXAMPLE_CASES = [
  {
    code: 'case-example-income-tax',
    categoryCode: 'INCOME_TAX',
    illustrationKey: 'INCOME_TAX',
    displayOrder: 1,
    featuredYn: true,
    ko: {
      title: '직장인 부업 소득 신고 준비',
      background: '근로소득과 별도 소득이 있는 상황에서 신고 자료를 정리하는 가상 예시입니다.',
      review: '소득의 종류와 지급 내역을 확인하고 전문가와 신고 여부를 검토하세요.',
    },
    en: {
      title: 'Income tax preparation for a side job',
      background: 'A fictional example of preparing records for wages and additional income.',
      review: 'Review income types and payment records with a professional to determine filing obligations.',
    },
  },
  {
    code: 'case-example-vat',
    categoryCode: 'VAT',
    illustrationKey: 'VAT',
    displayOrder: 2,
    featuredYn: false,
    ko: {
      title: '온라인 판매 사업자의 부가가치세 신고 준비',
      background: '온라인 쇼핑몰을 운영하는 사업자가 주문금액과 실제 플랫폼 정산 입금액이 달라 매출 및 매입 자료를 어떻게 정리해야 하는지 문의하는 가상 사례입니다.',
      review: '플랫폼별 주문·취소·반품 내역과 정산 명세를 대조하고, 판매 수수료 및 사업 관련 매입 증빙을 구분합니다. 과세유형과 매입세액 공제 가능 여부는 개별 검토가 필요합니다.',
    },
    en: {
      title: 'VAT preparation for an online seller',
      background: 'A fictional online seller asks how to organize sales and purchase records when order totals differ from platform payouts.',
      review: 'Reconcile orders, cancellations, returns and settlement reports. Separate platform fees and business purchase evidence; review taxpayer classification and input VAT eligibility individually.',
    },
  },
  {
    code: 'case-example-corporate-tax',
    categoryCode: 'CORPORATE_TAX',
    illustrationKey: 'CORPORATE_TAX',
    displayOrder: 3,
    featuredYn: false,
    ko: {
      title: '법인의 결산 및 법인세 신고 준비',
      background: '소규모 법인이 결산을 앞두고 법인카드 사용 내역, 급여, 고정자산 자료를 어떻게 정리해야 하는지 문의하는 가상 사례입니다.',
      review: '재무제표와 총계정원장을 준비하고 법인카드·계좌 내역, 급여 및 자산 취득 자료를 대조합니다. 회계상 비용과 세법상 인정 비용의 차이, 세무조정 및 공제 가능성을 검토합니다.',
    },
    en: {
      title: 'Corporate year-end and tax filing preparation',
      background: 'A fictional small corporation asks how to organize card transactions, payroll and fixed assets before year-end closing.',
      review: 'Prepare financial statements and ledgers; reconcile card, bank, payroll and asset records. Review differences between accounting and tax expenses, adjustments and potential credits.',
    },
  },
  {
    code: 'case-example-capital-gains',
    categoryCode: 'CAPITAL_GAINS',
    illustrationKey: 'CAPITAL_GAINS',
    displayOrder: 4,
    featuredYn: true,
    ko: {
      title: '주택 매도 전 확인할 사항',
      background: '주택 매도를 계획하는 상황을 가정한 가상 사례입니다.',
      review: '취득일, 보유 및 거주 이력, 다른 주택 보유 현황 등 사실관계를 정리하세요.',
    },
    en: {
      title: 'Checks before selling a home',
      background: 'A fictional example of planning a home sale.',
      review: 'Organize acquisition dates, ownership and residence history, and other property holdings.',
    },
  },
  {
    code: 'case-example-inheritance-gift',
    categoryCode: 'INHERITANCE_GIFT',
    illustrationKey: 'INHERITANCE_GIFT',
    displayOrder: 5,
    featuredYn: true,
    ko: {
      title: '가족 간 재산 이전 상담',
      background: '가족에게 재산을 이전하려는 상황을 가정한 가상 사례입니다.',
      review: '재산 종류, 이전 시점, 과거 증여 내역 등을 확인한 후 상담을 받으세요.',
    },
    en: {
      title: 'Family asset transfer consultation',
      background: 'A fictional example of transferring assets to family members.',
      review: 'Review asset types, transfer timing and prior gifts before consultation.',
    },
  },
  {
    code: 'case-example-business-tax',
    categoryCode: 'BUSINESS_TAX',
    illustrationKey: 'BUSINESS_TAX',
    displayOrder: 6,
    featuredYn: false,
    ko: {
      title: '신규 개인사업자의 장부 및 증빙 관리',
      background: '카페 창업을 준비하는 예비 사업자가 사업자등록과 개업 전후 비용, 카드 매출 및 직원 급여 자료 관리 방법을 문의하는 가상 사례입니다.',
      review: '사업 유형과 등록 관련 서류를 확인하고 사업용 거래와 개인 지출을 구분합니다. 임대차계약서, 매입 증빙, 매출 정산 및 급여 자료를 체계적으로 정리한 뒤 신고 의무를 검토합니다.',
    },
    en: {
      title: 'Bookkeeping and records for a new business',
      background: 'A fictional cafe founder asks about registration, startup expenses, card sales and employee payroll records.',
      review: 'Review business type and registration documents. Separate business and personal spending; organize leases, purchase evidence, sales settlements and payroll, then review filing obligations.',
    },
  },
  {
    code: 'case-example-year-end',
    categoryCode: 'YEAR_END',
    illustrationKey: 'YEAR_END',
    displayOrder: 7,
    featuredYn: false,
    ko: {
      title: '이직 직장인의 연말정산 준비',
      background: '연도 중 이직한 직장인이 전 직장 급여 자료와 연말정산 간소화 자료를 어떻게 준비해야 하는지 문의하는 가상 사례입니다.',
      review: '전 직장 원천징수영수증과 현 직장 급여 자료, 간소화 자료 및 누락 증빙을 확인합니다. 근로소득 합산 여부와 공제 요건을 검토한 후 정산 절차를 안내받도록 합니다.',
    },
    en: {
      title: 'Year-end settlement after changing jobs',
      background: 'A fictional employee who changed jobs during the year asks which prior employer and year-end settlement records to prepare.',
      review: 'Gather prior withholding certificates, current payroll records and simplified deduction records. Review wage aggregation and deduction eligibility before completing settlement.',
    },
  },
  {
    code: 'case-example-other-tax',
    categoryCode: 'OTHER_TAX',
    illustrationKey: 'OTHER_TAX',
    displayOrder: 8,
    featuredYn: false,
    ko: {
      title: '신고 누락 및 세금 정정 절차 상담',
      background: '이전에 제출한 신고서에서 비용 증빙이 누락된 사실을 발견한 납세자가 신고를 정정할 수 있는지 문의하는 가상 사례입니다.',
      review: '기존 신고서, 납부 내역, 누락 증빙 및 관련 날짜를 확인합니다. 신고 내용과 사실관계에 따라 수정신고·경정청구 등 적절한 절차와 기한을 전문가와 검토합니다.',
    },
    en: {
      title: 'Consultation on correcting a tax return',
      background: 'A fictional taxpayer discovers missing expense evidence in a previous return and asks whether it can be corrected.',
      review: 'Review the original return, payment records, missing evidence and relevant dates. Consult a professional on the appropriate correction procedure and applicable deadline.',
    },
  },
] as const;

const POLICIES = [
  {
    kind: 'TERMS',
    version: 'draft-1.0',
    ko: '목적 및 서비스: 혜윰은 세무정보 제공 및 온라인 상담 접수·답변 서비스를 제공합니다. 신고 대행이나 유료 업무는 별도 계약으로 정합니다.\n가입 및 이용: 이름, 아이디, 이메일, 생년월일, 휴대전화 번호 및 비밀번호를 등록하고 이메일 인증을 완료하면 가입됩니다. 만 14세 미만은 가입 및 상담 대상에서 제외합니다.\n상담 및 공개: 비밀 상담이 기본이며 공개는 별도 요청과 검수 후 가능합니다. 사례 활용은 별도 선택 동의를 받아 익명화합니다.',
    en: 'Purpose and services: Heyum provides tax information and online consultation request and reply services. Tax filing agency and paid work require a separate agreement.\nRegistration and use: Register with name, user ID, email, date of birth, mobile number and password, and verify your email. Users under age 14 are excluded.\nConsultation and publication: Private consultation is the default. Public display requires a separate request and review. Anonymized case use requires separate optional consent.',
  },
  {
    kind: 'MEMBER_PRIVACY',
    version: 'draft-1.0',
    ko: '항목: 이름, 아이디, 이메일, 생년월일, 휴대전화 번호, 비밀번호(단방향 해시 저장).\n목적: 계정 식별, 로그인 및 이메일 인증, 연령 확인, 상담 관리 및 필요한 연락·알림.\n보유: 탈퇴 시까지(법령상 보존 의무가 있는 경우 해당 기간 별도 보관). 동의를 거부할 수 있으며 거부 시 가입은 불가하지만 별도 비회원 상담 이용은 가능합니다.',
    en: 'Items: Name, user ID, email, date of birth, mobile phone number, password (stored as a one-way hash).\nPurpose: Account identification, sign-in and email verification, age check, consultation management and necessary notices.\nRetention: Until account withdrawal, except where statutory retention applies. You may refuse; registration is unavailable, but guest consultation remains available.',
  },
  {
    kind: 'GUEST_PRIVACY',
    version: 'draft-1.0',
    ko: '항목: 이메일 및 상담 입력 내용.\n목적: 상담 접수, 본인 이메일 확인, 답변 조회·알림.\n보유: 상담 종료 후 90일(제안값, 운영 확정 필요), 법령상 보존 의무 예외. 거부 시 비회원 상담 접수 불가. 주민번호, 계좌번호 등 불필요한 자료를 입력하지 마세요.',
    en: 'Items: Email address and consultation content.\nPurpose: Consultation intake, email verification, reply access and notices.\nRetention: 90 days after consultation closure (proposed, subject to final policy), except statutory retention. Refusal prevents guest consultation. Do not enter resident IDs or bank account numbers.',
  },
  {
    kind: 'CASE_CONSENT',
    version: 'draft-1.0',
    ko: '[선택] 상담 답변 완료 후 식별 정보를 제거한 익명화 상담사례로 재작성하여 홈페이지에 게시하는 데 동의합니다. 동의하지 않아도 상담 이용에 제한이 없으며, 동의 후에도 마이페이지에서 언제든 철회할 수 있습니다.',
    en: '[Optional] I consent to rewriting my completed consultation into an anonymized case study after removing identifying details. Refusal does not restrict consultation access, and consent may be withdrawn at any time in My Page.',
  },
] as const;

const SAMPLE_SCHEDULES = [
  {
    code: 'schedule-2027-01-vat',
    categoryCode: 'VAT',
    startDate: '2027-01-01',
    dueDate: '2027-01-25',
    sourceUrl: 'https://www.nts.go.kr/nts/cm/cntnts/cntntsView.do?cntntsId=7806',
    ko: { title: '부가가치세 확정신고·납부 (제2기 / 간이과세자)', target: '일반과세자 및 간이과세자', note: '공휴일·기한 연장 여부는 국세청 공식 공지를 확인하세요.' },
    en: { title: 'VAT Final Return & Payment (2nd Half / Simplified)', target: 'General and simplified VAT taxpayers', note: 'Verify holiday extensions with the National Tax Service.' },
  },
  {
    code: 'schedule-2027-03-corp',
    categoryCode: 'CORPORATE_TAX',
    startDate: '2027-03-01',
    dueDate: '2027-03-31',
    sourceUrl: 'https://www.nts.go.kr/nts/cm/cntnts/cntntsView.do?cntntsId=8649&mi=13323',
    ko: { title: '12월 결산법인 법인세 신고·납부', target: '12월 말 결산 영리·수익사업 법인', note: '성실신고확인 대상 법인은 별도 기한을 확인하세요.' },
    en: { title: 'Corporate Income Tax Filing (December Year-End)', target: 'Corporations with December fiscal year-end', note: 'Check extended deadlines for verified-return corporations.' },
  },
  {
    code: 'schedule-2027-05-income',
    categoryCode: 'INCOME_TAX',
    startDate: '2027-05-01',
    dueDate: '2027-05-31',
    sourceUrl: 'https://www.nts.go.kr/nts/cm/cntnts/cntntsView.do?cntntsId=7664&mi=2229',
    ko: { title: '종합소득세 확정신고·납부', target: '개인사업자, 프리랜서, 합산 대상 소득자', note: '성실신고확인 대상자는 6월 30일까지.' },
    en: { title: 'Individual Income Tax Annual Filing', target: 'Sole proprietors, freelancers and individuals with aggregate income', note: 'June 30 for qualifying verified-return taxpayers.' },
  },
  {
    code: 'schedule-2027-07-vat',
    categoryCode: 'VAT',
    startDate: '2027-07-01',
    dueDate: '2027-07-25',
    sourceUrl: 'https://www.nts.go.kr/nts/cm/cntnts/cntntsView.do?cntntsId=7806',
    ko: { title: '부가가치세 확정신고·납부 (제1기)', target: '일반과세자 (개인·법인)', note: '공휴일·기한 연장 여부는 국세청 공식 공지를 확인하세요.' },
    en: { title: 'VAT Final Return & Payment (1st Half)', target: 'General VAT taxpayers (individuals & corporations)', note: 'Verify holiday extensions with the National Tax Service.' },
  },
] as const;

type RawTaxGuide = [
  string,
  string,
  string[],
  string,
  string,
  string[],
  string[],
  [string, string][],
  string,
];

async function upsertContentWithReleases(
  client: import('pg').PoolClient,
  params: {
    kind: string;
    code: string;
    status: string;
    sourceUrl?: string | null;
    effectiveDate?: string | null;
    koTitle: string;
    koBody: Record<string, unknown>;
    enTitle: string;
    enBody: Record<string, unknown>;
  },
): Promise<string> {
  const existing = await client.query<{ content_id: string }>(
    `SELECT content_id FROM content WHERE code = $1`,
    [params.code],
  );

  let contentId: string;
  if (existing.rows[0]) {
    contentId = existing.rows[0].content_id;
  } else {
    const ins = await client.query<{ content_id: string }>(
      `INSERT INTO content (kind, code, status) VALUES ($1, $2, $3) RETURNING content_id`,
      [params.kind, params.code, params.status],
    );
    contentId = ins.rows[0]!.content_id;
  }

  for (const [locale, title, body] of [
    ['ko', params.koTitle, params.koBody],
    ['en', params.enTitle, params.enBody],
  ] as const) {
    const revExisting = await client.query<{ revision_id: string }>(
      `SELECT revision_id FROM content_revision WHERE content_id = $1 AND locale = $2 AND rev_no = 1`,
      [contentId, locale],
    );
    let revisionId: string;
    if (revExisting.rows[0]) {
      revisionId = revExisting.rows[0].revision_id;
    } else {
      const revIns = await client.query<{ revision_id: string }>(
        `INSERT INTO content_revision (content_id, locale, rev_no, title, body_json, source_url, effective_date, reviewed_at)
         VALUES ($1, $2, 1, $3, $4::jsonb, $5, $6, NOW())
         RETURNING revision_id`,
        [
          contentId,
          locale,
          title,
          JSON.stringify(body),
          params.sourceUrl ?? null,
          params.effectiveDate ?? null,
        ],
      );
      revisionId = revIns.rows[0]!.revision_id;
    }

    await client.query(
      `INSERT INTO content_release (content_id, locale, revision_id)
       VALUES ($1, $2, $3)
       ON CONFLICT (content_id, locale) DO NOTHING`,
      [contentId, locale, revisionId],
    );
  }

  return contentId;
}

export async function runSeed(options?: {
  bootstrapAdminEmail?: string;
  bootstrapAdminPassword?: string;
}): Promise<SeedSummary> {
  await runMigrations();

  const rawGuidesPath = path.resolve(process.cwd(), 'docs/request/tax-guides.json');
  const rawGuides = JSON.parse(fs.readFileSync(rawGuidesPath, 'utf8')) as RawTaxGuide[];

  return withTransaction(async (client) => {
    // 1. Roles
    const roleIds = new Map<string, string>();
    for (const r of ROLES) {
      await client.query(
        `INSERT INTO role (code, label_ko, label_en)
         VALUES ($1, $2, $3)
         ON CONFLICT (code) DO NOTHING`,
        [r.code, r.labelKo, r.labelEn],
      );
      const res = await client.query<{ role_id: string }>(`SELECT role_id FROM role WHERE code = $1`, [r.code]);
      roleIds.set(r.code, res.rows[0]!.role_id);
    }

    // 2. Tax Categories (8)
    const categoryIds = new Map<string, string>();
    for (const c of TAX_CATEGORIES) {
      await client.query(
        `INSERT INTO tax_category (code, sort_order)
         VALUES ($1, $2)
         ON CONFLICT (code) DO NOTHING`,
        [c.code, c.sortOrder],
      );
      const res = await client.query<{ category_id: string }>(
        `SELECT category_id FROM tax_category WHERE code = $1`,
        [c.code],
      );
      categoryIds.set(c.code, res.rows[0]!.category_id);
    }

    // 3. Services (9) + Content
    for (const s of SERVICES) {
      const catId = categoryIds.get(s.categoryCode)!;
      await client.query(
        `INSERT INTO service (code, category_id, group_code, sort_order, active)
         VALUES ($1, $2, $3, $4, TRUE)
         ON CONFLICT (code) DO NOTHING`,
        [s.code, catId, s.groupCode, s.sortOrder],
      );

      await upsertContentWithReleases(client, {
        kind: 'SERVICE',
        code: `service-${s.code}`,
        status: 'PUBLISHED',
        koTitle: s.ko.title,
        koBody: {
          serviceCode: s.code,
          categoryCode: s.categoryCode,
          groupCode: s.groupCode,
          short: s.ko.short,
          summary: s.ko.summary,
          docs: s.ko.docs,
          topics: s.ko.topics,
          photoId: s.photoId,
          altPhotoId: s.altPhotoId,
        },
        enTitle: s.en.title,
        enBody: {
          serviceCode: s.code,
          categoryCode: s.categoryCode,
          groupCode: s.groupCode,
          short: s.en.short,
          summary: s.en.summary,
          docs: s.en.docs,
          topics: s.en.topics,
          photoId: s.photoId,
          altPhotoId: s.altPhotoId,
        },
      });
    }

    // 4. Tax Guides (8) from docs/request/tax-guides.json
    for (let i = 0; i < TAX_CATEGORIES.length; i++) {
      const cat = TAX_CATEGORIES[i]!;
      const raw = rawGuides[i]!;
      const en = EN_GUIDES[i]!;
      await upsertContentWithReleases(client, {
        kind: 'GUIDE',
        code: `guide-${cat.code.toLowerCase()}`,
        status: 'PUBLISHED',
        sourceUrl: raw[8],
        effectiveDate: '2026-11-28',
        koTitle: raw[0],
        koBody: {
          categoryCode: cat.code,
          summary: raw[1],
          targets: raw[2],
          deadline: raw[3],
          formula: raw[4],
          deductions: raw[5],
          documents: raw[6],
          faqs: raw[7],
          photoId: cat.photoId,
        },
        enTitle: en.title,
        enBody: {
          categoryCode: cat.code,
          summary: en.summary,
          targets: en.targets,
          deadline: en.deadline,
          formula: en.formula,
          deductions: en.deductions,
          documents: en.documents,
          faqs: en.faqs,
          photoId: cat.photoId,
        },
      });
    }

    // 5. Example Case Studies (8)
    for (const c of EXAMPLE_CASES) {
      const catId = categoryIds.get(c.categoryCode)!;
      const contentId = await upsertContentWithReleases(client, {
        kind: 'CASE',
        code: c.code,
        status: 'PUBLISHED',
        effectiveDate: '2026-11-30',
        koTitle: c.ko.title,
        koBody: {
          background: c.ko.background,
          review: c.ko.review,
          isExample: true,
        },
        enTitle: c.en.title,
        enBody: {
          background: c.en.background,
          review: c.en.review,
          isExample: true,
        },
      });

      await client.query(
        `INSERT INTO case_study (content_id, category_id, illustration_key, display_order, featured_yn, source_type)
         VALUES ($1, $2, $3, $4, $5, 'EXAMPLE')
         ON CONFLICT (content_id) DO NOTHING`,
        [contentId, catId, c.illustrationKey, c.displayOrder, c.featuredYn],
      );
    }

    // 6. Policies (4 kinds x 2 locales = 8 active versions)
    for (const p of POLICIES) {
      for (const locale of ['ko', 'en'] as const) {
        await client.query(
          `INSERT INTO policy_version (kind, locale, version, body, effective_at, status)
           VALUES ($1, $2, $3, $4, '2026-12-05T00:00:00Z', 'ACTIVE')
           ON CONFLICT (kind, locale, version) DO NOTHING`,
          [p.kind, locale, p.version, p[locale]],
        );
      }
    }

    // 7. Sample Official Tax Schedules
    for (const s of SAMPLE_SCHEDULES) {
      const catId = categoryIds.get(s.categoryCode)!;
      const contentId = await upsertContentWithReleases(client, {
        kind: 'SCHEDULE',
        code: s.code,
        status: 'PUBLISHED',
        sourceUrl: s.sourceUrl,
        effectiveDate: s.dueDate,
        koTitle: s.ko.title,
        koBody: { target: s.ko.target, note: s.ko.note },
        enTitle: s.en.title,
        enBody: { target: s.en.target, note: s.en.note },
      });

      await client.query(
        `INSERT INTO tax_schedule (category_id, due_date, start_date, content_id, source_url)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (content_id) DO NOTHING`,
        [catId, s.dueDate, s.startDate, contentId, s.sourceUrl],
      );
    }

    // 8. Optional bootstrap SYSTEM_ADMIN (no MFA enabled yet -> forced /admin/mfa/setup on first login)
    let bootstrapAdminCreated = false;
    const adminEmail = (options?.bootstrapAdminEmail ?? process.env.BOOTSTRAP_ADMIN_EMAIL)?.trim().toLowerCase();
    const adminPassword = options?.bootstrapAdminPassword ?? process.env.BOOTSTRAP_ADMIN_PASSWORD;
    if (adminEmail && adminPassword) {
      const existingAdmin = await client.query<{ member_id: string }>(
        `SELECT member_id FROM member WHERE LOWER(email_norm) = $1 AND status <> 'WITHDRAWN'`,
        [adminEmail],
      );
      if (!existingAdmin.rows[0]) {
        const pwHash = await argon2Hash(adminPassword, {
          algorithm: 2, // Argon2id
          memoryCost: 19456,
          timeCost: 2,
          parallelism: 1,
        });
        const baseLogin = adminEmail
          .split('@')[0]!
          .replace(/[^A-Za-z0-9_]/g, '_')
          .slice(0, 26);
        const adminLoginId = baseLogin.length >= 4 ? baseLogin : `adm_${baseLogin}`.padEnd(8, '0');
        const mIns = await client.query<{ member_id: string }>(
          `INSERT INTO member (email_norm, name, login_id, birth_date, mobile_cipher, password_hash, email_verified_at, status)
           VALUES ($1, '시스템 관리자', $2, '1990-01-01', NULL, $3, NOW(), 'ACTIVE')
           RETURNING member_id`,
          [adminEmail, adminLoginId, pwHash],
        );
        const memberId = mIns.rows[0]!.member_id;
        await client.query(`INSERT INTO staff (member_id, active) VALUES ($1, TRUE)`, [memberId]);
        await client.query(
          `INSERT INTO member_role (member_id, role_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
          [memberId, roleIds.get('SYSTEM_ADMIN')!],
        );
        bootstrapAdminCreated = true;
      }
    }

    return {
      categories: TAX_CATEGORIES.length,
      services: SERVICES.length,
      roles: ROLES.length,
      guides: TAX_CATEGORIES.length,
      exampleCases: EXAMPLE_CASES.length,
      policies: POLICIES.length * 2,
      schedules: SAMPLE_SCHEDULES.length,
      bootstrapAdminCreated,
    };
  });
}

const isCli =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isCli) {
  runSeed()
    .then(async (summary) => {
      console.log('[heyum-seed] complete', summary);
      await closePool();
    })
    .catch(async (err) => {
      console.error('[heyum-seed] failed', err);
      await closePool();
      process.exit(1);
    });
}
