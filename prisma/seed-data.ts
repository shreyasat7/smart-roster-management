/**
 * The seed dataset, as declarative tables.
 *
 * A fictional but internally consistent operations book for a CX company
 * serving 28 D2C brands with 39 employees across 7 pods (6 client pods plus a
 * shared services bench).
 *
 * WHY 28 BRANDS
 * The brief asks for three things at once: at least 30 employees, roughly 80%
 * of brands handled by a single dedicated employee, and the remaining brands
 * staffed by "two or three" people. Those three statements pin down the brand
 * count. With S single-resource brands (1 employee each), M multi-resource
 * brands (3 each) and c employees who work across both, the headcount is
 * S + 3M - c, with S = 0.8B and M = 0.2B. Solving 1.4B - c = 34 gives B = 28
 * for c = 6. At 12 brands the same rules only support 16 employees, so a
 * 12-brand dataset with 34 people would have had to pile 10+ employees onto a
 * single "multi-resource" brand, which contradicts the brief's own description.
 * See docs/ASSUMPTIONS.md. Nothing in the code depends on these numbers.
 *
 * STAFFING SHAPE
 *   22 of 28 brands (78.6%) are single-resource: one employee owns every
 *   process for that brand.
 *   6 brands are multi-resource. They cover both patterns the brief calls for:
 *     - separate processes per employee  (Aurea Jewels, Solace Sleep, Vireo
 *       Organics, Harbour Pets)
 *     - several employees sharing one process (Ironpeak CS with three agents,
 *       Peakform CS with three)
 *   5 further employees form a Shared Services Bench with no standing
 *   assignment: they exist to cover absences on dedicated processes, which is
 *   otherwise impossible when every agent already owns a brand's support desk.
 *   6 employees work across two brands. A cross-brand employee is never given
 *   a second *dedicated* process (Customer Support or Escalations), because one
 *   person cannot give undivided attention to two clients in the same window -
 *   that would be an unsatisfiable roster by construction.
 */

export const SHIFTS = [
  { id: "sh-gen", code: "GEN", name: "General (09:30-18:30)", startMinute: 570, endMinute: 1110, crossesMidnight: false },
  { id: "sh-early", code: "EARLY", name: "Early (07:00-16:00)", startMinute: 420, endMinute: 960, crossesMidnight: false },
  { id: "sh-late", code: "LATE", name: "Late (14:00-23:00)", startMinute: 840, endMinute: 1380, crossesMidnight: false },
  { id: "sh-night", code: "NIGHT", name: "Night (22:00-07:00)", startMinute: 1320, endMinute: 420, crossesMidnight: true },
];

export const PROCESSES = [
  { id: "pr-cs", code: "CS", name: "Customer Support", description: "Live chat, email and inbound calls. Needs an agent present for the whole window.", requiresDedicatedAgent: true },
  { id: "pr-acc", code: "ACC", name: "Abandoned Cart Conversions", description: "Outbound recovery of abandoned carts. Batched work that can share an agent's day.", requiresDedicatedAgent: false },
  { id: "pr-ndr", code: "NDR", name: "Non-Delivery Report Management", description: "Reattempt coordination with couriers on failed deliveries.", requiresDedicatedAgent: false },
  { id: "pr-ret", code: "RET", name: "Retention", description: "Win-back and subscription save desk. Campaign driven, weekday work.", requiresDedicatedAgent: false },
  { id: "pr-esc", code: "ESC", name: "Escalations & Social", description: "Public social complaints and legal-risk escalations. A scarce specialist skill held by only three employees.", requiresDedicatedAgent: true },
];

export const PODS = [
  { id: "pod-alpha", code: "ALPHA", name: "Pod Alpha - Fashion & Apparel", podLeadId: "emp-ananya" },
  { id: "pod-bravo", code: "BRAVO", name: "Pod Bravo - Beauty & Personal Care", podLeadId: "emp-nikhil" },
  { id: "pod-charlie", code: "CHARLIE", name: "Pod Charlie - Food & Beverage", podLeadId: "emp-shalini" },
  { id: "pod-delta", code: "DELTA", name: "Pod Delta - Electronics & Gadgets", podLeadId: "emp-rahul" },
  { id: "pod-echo", code: "ECHO", name: "Pod Echo - Home & Living", podLeadId: "emp-deepika" },
  { id: "pod-foxtrot", code: "FOXTROT", name: "Pod Foxtrot - Health & Wellness (Enterprise)", podLeadId: "emp-karthik" },
  { id: "pod-float", code: "FLOAT", name: "Shared Services Bench", podLeadId: "emp-ira" },
];

type Emp = {
  id: string; empCode: string; name: string; email: string; podId: string;
  role?: "AGENT" | "POD_LEAD" | "OPS_MANAGER";
  maxDailyAssignments?: number; maxConsecutiveWorkDays?: number; weeklyOffQuota?: number;
  preferredWeeklyOffs?: string; preferredShiftId?: string | null; avoidWeekendWork?: boolean; notes?: string;
};

export const EMPLOYEES: Emp[] = [
  // ---- Pod Alpha
  { id: "emp-ananya", empCode: "DS-001", name: "Ananya Raghunathan", email: "ananya.r@datastraw.example", podId: "pod-alpha", role: "POD_LEAD", preferredShiftId: "sh-late", preferredWeeklyOffs: "0", notes: "Escalations specialist - one of only three ESC-trained employees. Covers Solace Sleep's escalation desk outside her own pod." },
  { id: "emp-rohit", empCode: "DS-002", name: "Rohit Deshmukh", email: "rohit.d@datastraw.example", podId: "pod-alpha", preferredWeeklyOffs: "0", notes: "Sole owner of Thread Theory - all three processes." },
  { id: "emp-meera", empCode: "DS-003", name: "Meera Krishnan", email: "meera.k@datastraw.example", podId: "pod-alpha", preferredWeeklyOffs: "0", avoidWeekendWork: true, notes: "Contractual fixed Sunday off." },
  { id: "emp-faizan", empCode: "DS-004", name: "Faizan Qureshi", email: "faizan.q@datastraw.example", podId: "pod-alpha", preferredWeeklyOffs: "5", notes: "Sole owner of Loom & Lace." },
  { id: "emp-tanvi", empCode: "DS-005", name: "Tanvi Shelke", email: "tanvi.s@datastraw.example", podId: "pod-alpha", preferredWeeklyOffs: "0,6", avoidWeekendWork: true, notes: "Works across Indigo Mills and Aurea Jewels (cart recovery)." },
  { id: "emp-aditya", empCode: "DS-006", name: "Aditya Barman", email: "aditya.b@datastraw.example", podId: "pod-alpha", preferredWeeklyOffs: "2", notes: "Works across Kasa Denim and Aurea Jewels (NDR)." },

  // ---- Pod Bravo
  { id: "emp-nikhil", empCode: "DS-007", name: "Nikhil Varghese", email: "nikhil.v@datastraw.example", podId: "pod-bravo", role: "POD_LEAD", preferredWeeklyOffs: "0", notes: "Working pod lead - owns Amara Beauty and runs Vireo retention." },
  { id: "emp-pallavi", empCode: "DS-008", name: "Pallavi Nair", email: "pallavi.n@datastraw.example", podId: "pod-bravo", preferredWeeklyOffs: "0", notes: "Sole owner of Veda Skincare - support, cart recovery and retention." },
  { id: "emp-sahil", empCode: "DS-009", name: "Sahil Mehrotra", email: "sahil.m@datastraw.example", podId: "pod-bravo", preferredWeeklyOffs: "3" },
  { id: "emp-ritika", empCode: "DS-010", name: "Ritika Bose", email: "ritika.b@datastraw.example", podId: "pod-bravo", preferredWeeklyOffs: "0", notes: "Sole owner of Petal & Pour." },
  { id: "emp-omkar", empCode: "DS-011", name: "Omkar Jadhav", email: "omkar.j@datastraw.example", podId: "pod-bravo", preferredWeeklyOffs: "6", notes: "Works across Cedarwood Grooming and Solace Sleep (NDR)." },

  // ---- Pod Charlie
  { id: "emp-shalini", empCode: "DS-012", name: "Shalini Iyer", email: "shalini.i@datastraw.example", podId: "pod-charlie", role: "POD_LEAD", preferredWeeklyOffs: "0", notes: "Working pod lead - sole owner of Sattva Foods." },
  { id: "emp-devansh", empCode: "DS-013", name: "Devansh Kulkarni", email: "devansh.k@datastraw.example", podId: "pod-charlie", preferredWeeklyOffs: "0", notes: "Contractual fixed Sunday off, which matches Kettle & Co's calendar." },
  { id: "emp-anjali", empCode: "DS-014", name: "Anjali Pillai", email: "anjali.p@datastraw.example", podId: "pod-charlie", preferredShiftId: "sh-early", preferredWeeklyOffs: "2", notes: "Contractual fixed Tuesday off, which collides with Zest's Tuesday-to-Saturday NDR calendar." },
  { id: "emp-harshit", empCode: "DS-015", name: "Harshit Sinha", email: "harshit.s@datastraw.example", podId: "pod-charlie", preferredWeeklyOffs: "0" },

  // ---- Pod Delta
  { id: "emp-rahul", empCode: "DS-016", name: "Rahul Chatterjee", email: "rahul.c@datastraw.example", podId: "pod-delta", role: "POD_LEAD", preferredWeeklyOffs: "0", notes: "Working pod lead - sole owner of Voltwise." },
  { id: "emp-swati", empCode: "DS-017", name: "Swati Gokhale", email: "swati.g@datastraw.example", podId: "pod-delta", preferredShiftId: "sh-early", preferredWeeklyOffs: "0", notes: "Sole owner of Nimbus Audio, whose support desk runs 365 days a year." },
  { id: "emp-imran", empCode: "DS-018", name: "Imran Shaikh", email: "imran.s@datastraw.example", podId: "pod-delta", preferredShiftId: "sh-late", preferredWeeklyOffs: "0", notes: "Sole owner of Cobalt Tech, a US-hours account on the late shift." },
  { id: "emp-kavya", empCode: "DS-019", name: "Kavya Reddy", email: "kavya.r@datastraw.example", podId: "pod-delta", preferredWeeklyOffs: "6", notes: "Sole owner of Pixelcraft." },
  { id: "emp-yash", empCode: "DS-020", name: "Yash Trivedi", email: "yash.t@datastraw.example", podId: "pod-delta", preferredWeeklyOffs: "0", notes: "Sole owner of Nova Peripherals." },

  // ---- Pod Echo
  { id: "emp-deepika", empCode: "DS-021", name: "Deepika Menon", email: "deepika.m@datastraw.example", podId: "pod-echo", role: "POD_LEAD", preferredWeeklyOffs: "0", notes: "Working pod lead - runs Harbour Pets support for Pod Delta." },
  { id: "emp-arjun", empCode: "DS-022", name: "Arjun Bhatt", email: "arjun.b@datastraw.example", podId: "pod-echo", preferredWeeklyOffs: "0", notes: "Sole owner of Lumio Living - all three processes." },
  { id: "emp-sneha", empCode: "DS-023", name: "Sneha Rawat", email: "sneha.r@datastraw.example", podId: "pod-echo", preferredWeeklyOffs: "0", notes: "Works across Marigold Home and Harbour Pets." },
  { id: "emp-vikram", empCode: "DS-024", name: "Vikram Salvi", email: "vikram.s@datastraw.example", podId: "pod-echo", preferredWeeklyOffs: "1", notes: "Works across Terra Pots and Vireo Organics." },

  // ---- Pod Foxtrot (enterprise)
  { id: "emp-karthik", empCode: "DS-025", name: "Karthik Subramanian", email: "karthik.s@datastraw.example", podId: "pod-foxtrot", role: "POD_LEAD", preferredShiftId: "sh-late", preferredWeeklyOffs: "0", notes: "ESC-trained. Sole owner of Ironpeak's 365-day escalations desk - a deliberate single point of failure." },
  { id: "emp-ishita", empCode: "DS-026", name: "Ishita Chaudhary", email: "ishita.c@datastraw.example", podId: "pod-foxtrot", preferredWeeklyOffs: "0", notes: "ESC-trained and on Ironpeak support. Away 16-23 March on approved annual leave." },
  { id: "emp-manav", empCode: "DS-027", name: "Manav Kapoor", email: "manav.k@datastraw.example", podId: "pod-foxtrot", preferredWeeklyOffs: "6" },
  { id: "emp-rhea", empCode: "DS-028", name: "Rhea D'Souza", email: "rhea.d@datastraw.example", podId: "pod-foxtrot", preferredWeeklyOffs: "0" },
  { id: "emp-siddharth", empCode: "DS-029", name: "Siddharth Rane", email: "siddharth.r@datastraw.example", podId: "pod-foxtrot", preferredWeeklyOffs: "5" },
  { id: "emp-aparna", empCode: "DS-030", name: "Aparna Joshi", email: "aparna.j@datastraw.example", podId: "pod-foxtrot", preferredWeeklyOffs: "0", avoidWeekendWork: true },
  { id: "emp-zoya", empCode: "DS-031", name: "Zoya Ansari", email: "zoya.a@datastraw.example", podId: "pod-foxtrot", preferredWeeklyOffs: "0" },
  { id: "emp-nitin", empCode: "DS-032", name: "Nitin Patil", email: "nitin.p@datastraw.example", podId: "pod-foxtrot", preferredWeeklyOffs: "4" },
  { id: "emp-pooja", empCode: "DS-033", name: "Pooja Hegde", email: "pooja.h@datastraw.example", podId: "pod-foxtrot", preferredWeeklyOffs: "0,6", avoidWeekendWork: true },
  { id: "emp-neha", empCode: "DS-034", name: "Neha Vaidya", email: "neha.v@datastraw.example", podId: "pod-foxtrot", preferredWeeklyOffs: "4" },

  // ---- Shared Services Bench
  //
  // These five hold no standing assignment by design. In a book where every
  // agent is the dedicated support owner of a brand there is, by construction,
  // nobody free to cover a dedicated process when an owner takes leave: one
  // person cannot give undivided attention to two clients in the same window.
  // A real CX operation solves this with a float bench, so the dataset models
  // one. They are the pool the engine draws on for backup cover, and every
  // such assignment is flagged so the manager sees it.
  { id: "emp-ira", empCode: "DS-035", name: "Ira Fernandes", email: "ira.f@datastraw.example", podId: "pod-float", role: "POD_LEAD", preferredWeeklyOffs: "0", maxDailyAssignments: 3, notes: "Bench lead. Covers support and NDR across any pod, and is the fourth of only four employees trained on Escalations." },
  { id: "emp-vedant", empCode: "DS-036", name: "Vedant Rao", email: "vedant.r@datastraw.example", podId: "pod-float", preferredWeeklyOffs: "0", maxDailyAssignments: 3, notes: "Float agent - support and cart recovery." },
  { id: "emp-simran", empCode: "DS-037", name: "Simran Kaur", email: "simran.k@datastraw.example", podId: "pod-float", preferredShiftId: "sh-early", preferredWeeklyOffs: "6", maxDailyAssignments: 3, notes: "Float agent trained on the early shift - the natural cover for Zest and Nimbus." },
  { id: "emp-joel", empCode: "DS-038", name: "Joel Mathew", email: "joel.m@datastraw.example", podId: "pod-float", preferredShiftId: "sh-late", preferredWeeklyOffs: "0", maxDailyAssignments: 3, notes: "Float agent trained on the late shift - the natural cover for Cobalt Tech." },
  { id: "emp-prisha", empCode: "DS-039", name: "Prisha Agarwal", email: "prisha.a@datastraw.example", podId: "pod-float", preferredWeeklyOffs: "5", maxDailyAssignments: 3, notes: "Float agent - NDR, retention and support." },
];

type Cal =
  | "ALL_DAYS_365"
  | "ALL_DAYS_EXCEPT_PUBLIC_HOLIDAYS"
  | "SUNDAY_AND_PUBLIC_HOLIDAYS_OFF"
  | "WEEKDAYS_ONLY"
  | "CUSTOM";

interface ProcSpec {
  process: string;
  calendar: Cal;
  custom?: string;
  minStaff?: number;
  minStaffWeekend?: number | null;
  /** Employees who own this brand-process. */
  owners: string[];
  notes?: string;
  shift?: string;
}

interface BrandSpec {
  id: string;
  code: string;
  name: string;
  podId: string;
  tier: "ENTERPRISE" | "GROWTH" | "STARTER";
  description: string;
  /** Default shift for every process of this brand. */
  shift: string;
  processes: ProcSpec[];
}

/**
 * 22 single-resource brands, then 6 multi-resource brands.
 * The owner list on each process is the single source of truth for both the
 * BrandProcess rows and the Assignment rows, so the two can never disagree.
 */
export const BRAND_SPECS: BrandSpec[] = [
  // ======================= SINGLE-RESOURCE (22) =======================
  { id: "br-thread", code: "TT", name: "Thread Theory", podId: "pod-alpha", tier: "GROWTH", shift: "sh-gen",
    description: "Contemporary apparel. One dedicated resource across all three processes.",
    processes: [
      { process: "pr-cs", calendar: "ALL_DAYS_EXCEPT_PUBLIC_HOLIDAYS", owners: ["emp-rohit"] },
      { process: "pr-acc", calendar: "SUNDAY_AND_PUBLIC_HOLIDAYS_OFF", owners: ["emp-rohit"] },
      { process: "pr-ndr", calendar: "SUNDAY_AND_PUBLIC_HOLIDAYS_OFF", owners: ["emp-rohit"] },
    ] },
  { id: "br-saanjh", code: "SE", name: "Saanjh Ethnic", podId: "pod-alpha", tier: "STARTER", shift: "sh-gen",
    description: "Ethnic wear. Closed on Sundays, which matches the owner's contractual off day.",
    processes: [
      { process: "pr-cs", calendar: "SUNDAY_AND_PUBLIC_HOLIDAYS_OFF", owners: ["emp-meera"] },
      { process: "pr-ndr", calendar: "SUNDAY_AND_PUBLIC_HOLIDAYS_OFF", owners: ["emp-meera"] },
    ] },
  { id: "br-loom", code: "LL", name: "Loom & Lace", podId: "pod-alpha", tier: "STARTER", shift: "sh-gen",
    description: "Occasion wear.",
    processes: [
      { process: "pr-cs", calendar: "ALL_DAYS_EXCEPT_PUBLIC_HOLIDAYS", owners: ["emp-faizan"] },
      { process: "pr-ndr", calendar: "WEEKDAYS_ONLY", owners: ["emp-faizan"] },
    ] },
  { id: "br-indigo", code: "IM", name: "Indigo Mills", podId: "pod-alpha", tier: "STARTER", shift: "sh-gen",
    description: "Sustainable basics.",
    processes: [
      { process: "pr-cs", calendar: "SUNDAY_AND_PUBLIC_HOLIDAYS_OFF", owners: ["emp-tanvi"] },
      { process: "pr-acc", calendar: "WEEKDAYS_ONLY", owners: ["emp-tanvi"] },
    ] },
  { id: "br-kasa", code: "KD", name: "Kasa Denim", podId: "pod-alpha", tier: "STARTER", shift: "sh-gen",
    description: "Denim specialist.",
    processes: [
      { process: "pr-cs", calendar: "SUNDAY_AND_PUBLIC_HOLIDAYS_OFF", owners: ["emp-aditya"] },
      { process: "pr-ndr", calendar: "WEEKDAYS_ONLY", owners: ["emp-aditya"] },
    ] },

  { id: "br-veda", code: "VS", name: "Veda Skincare", podId: "pod-bravo", tier: "GROWTH", shift: "sh-gen",
    description: "Ayurvedic skincare with a large subscription base.",
    processes: [
      { process: "pr-cs", calendar: "ALL_DAYS_EXCEPT_PUBLIC_HOLIDAYS", owners: ["emp-pallavi"] },
      { process: "pr-acc", calendar: "SUNDAY_AND_PUBLIC_HOLIDAYS_OFF", owners: ["emp-pallavi"] },
      { process: "pr-ret", calendar: "WEEKDAYS_ONLY", owners: ["emp-pallavi"] },
    ] },
  { id: "br-glow", code: "GT", name: "Glow Theory", podId: "pod-bravo", tier: "STARTER", shift: "sh-gen",
    description: "Colour cosmetics.",
    processes: [
      { process: "pr-cs", calendar: "SUNDAY_AND_PUBLIC_HOLIDAYS_OFF", owners: ["emp-sahil"] },
      { process: "pr-ndr", calendar: "WEEKDAYS_ONLY", owners: ["emp-sahil"] },
    ] },
  { id: "br-amara", code: "AB", name: "Amara Beauty", podId: "pod-bravo", tier: "GROWTH", shift: "sh-gen",
    description: "Premium haircare.",
    processes: [
      { process: "pr-cs", calendar: "ALL_DAYS_EXCEPT_PUBLIC_HOLIDAYS", owners: ["emp-nikhil"] },
      { process: "pr-ret", calendar: "WEEKDAYS_ONLY", owners: ["emp-nikhil"] },
    ] },
  { id: "br-petal", code: "PP", name: "Petal & Pour", podId: "pod-bravo", tier: "STARTER", shift: "sh-gen",
    description: "Fragrance and bath.",
    processes: [
      { process: "pr-cs", calendar: "SUNDAY_AND_PUBLIC_HOLIDAYS_OFF", owners: ["emp-ritika"] },
      { process: "pr-acc", calendar: "WEEKDAYS_ONLY", owners: ["emp-ritika"] },
    ] },
  { id: "br-cedar", code: "CG", name: "Cedarwood Grooming", podId: "pod-bravo", tier: "STARTER", shift: "sh-gen",
    description: "Men's grooming.",
    processes: [
      { process: "pr-cs", calendar: "SUNDAY_AND_PUBLIC_HOLIDAYS_OFF", owners: ["emp-omkar"] },
      { process: "pr-ndr", calendar: "WEEKDAYS_ONLY", owners: ["emp-omkar"] },
    ] },

  { id: "br-kettle", code: "KC", name: "Kettle & Co", podId: "pod-charlie", tier: "STARTER", shift: "sh-gen",
    description: "Speciality tea and coffee. Cart recovery runs on a custom three-day calendar.",
    processes: [
      { process: "pr-cs", calendar: "SUNDAY_AND_PUBLIC_HOLIDAYS_OFF", owners: ["emp-devansh"] },
      { process: "pr-acc", calendar: "CUSTOM", custom: "1,3,5", owners: ["emp-devansh"], notes: "Campaign calling runs Monday, Wednesday and Friday only." },
    ] },
  { id: "br-zest", code: "ZB", name: "Zest Beverages", podId: "pod-charlie", tier: "GROWTH", shift: "sh-early",
    description: "Cold-pressed juices served on the early shift to match dispatch.",
    processes: [
      { process: "pr-cs", calendar: "ALL_DAYS_EXCEPT_PUBLIC_HOLIDAYS", owners: ["emp-anjali"] },
      { process: "pr-ndr", calendar: "CUSTOM", custom: "2,3,4,5,6", owners: ["emp-anjali"], notes: "Courier reattempts run Tuesday to Saturday, which collides with the owner's contractual Tuesday off." },
    ] },
  { id: "br-sattva", code: "SF", name: "Sattva Foods", podId: "pod-charlie", tier: "GROWTH", shift: "sh-gen",
    description: "Packaged health foods.",
    processes: [
      { process: "pr-cs", calendar: "ALL_DAYS_EXCEPT_PUBLIC_HOLIDAYS", owners: ["emp-shalini"] },
      { process: "pr-acc", calendar: "SUNDAY_AND_PUBLIC_HOLIDAYS_OFF", owners: ["emp-shalini"] },
      { process: "pr-ndr", calendar: "SUNDAY_AND_PUBLIC_HOLIDAYS_OFF", owners: ["emp-shalini"] },
    ] },
  { id: "br-brewline", code: "BL", name: "Brewline", podId: "pod-charlie", tier: "STARTER", shift: "sh-gen",
    description: "Craft brewing kits.",
    processes: [
      { process: "pr-cs", calendar: "SUNDAY_AND_PUBLIC_HOLIDAYS_OFF", owners: ["emp-harshit"] },
      { process: "pr-ndr", calendar: "WEEKDAYS_ONLY", owners: ["emp-harshit"] },
    ] },

  { id: "br-nimbus", code: "NA", name: "Nimbus Audio", podId: "pod-delta", tier: "GROWTH", shift: "sh-early",
    description: "Audio hardware. Contractual 365-day support including Sundays and public holidays.",
    processes: [
      { process: "pr-cs", calendar: "ALL_DAYS_365", owners: ["emp-swati"], notes: "365-day cover carried by a single assigned employee - the headline single-resource risk." },
      { process: "pr-ndr", calendar: "SUNDAY_AND_PUBLIC_HOLIDAYS_OFF", owners: ["emp-swati"] },
    ] },
  { id: "br-cobalt", code: "CT", name: "Cobalt Tech", podId: "pod-delta", tier: "GROWTH", shift: "sh-late",
    description: "US-market accessories, served on the late shift.",
    processes: [
      { process: "pr-cs", calendar: "ALL_DAYS_EXCEPT_PUBLIC_HOLIDAYS", owners: ["emp-imran"] },
      { process: "pr-acc", calendar: "WEEKDAYS_ONLY", owners: ["emp-imran"] },
      { process: "pr-ndr", calendar: "WEEKDAYS_ONLY", owners: ["emp-imran"] },
    ] },
  { id: "br-voltwise", code: "VW", name: "Voltwise", podId: "pod-delta", tier: "STARTER", shift: "sh-gen",
    description: "Home charging and power.",
    processes: [
      { process: "pr-cs", calendar: "ALL_DAYS_EXCEPT_PUBLIC_HOLIDAYS", owners: ["emp-rahul"] },
      { process: "pr-ndr", calendar: "WEEKDAYS_ONLY", owners: ["emp-rahul"] },
    ] },
  { id: "br-pixelcraft", code: "PX", name: "Pixelcraft", podId: "pod-delta", tier: "STARTER", shift: "sh-gen",
    description: "Creator peripherals.",
    processes: [
      { process: "pr-cs", calendar: "SUNDAY_AND_PUBLIC_HOLIDAYS_OFF", owners: ["emp-kavya"] },
      { process: "pr-acc", calendar: "WEEKDAYS_ONLY", owners: ["emp-kavya"] },
    ] },
  { id: "br-nova", code: "NP", name: "Nova Peripherals", podId: "pod-delta", tier: "STARTER", shift: "sh-gen",
    description: "Keyboards and mice.",
    processes: [
      { process: "pr-cs", calendar: "SUNDAY_AND_PUBLIC_HOLIDAYS_OFF", owners: ["emp-yash"] },
      { process: "pr-ndr", calendar: "WEEKDAYS_ONLY", owners: ["emp-yash"] },
    ] },

  { id: "br-lumio", code: "LU", name: "Lumio Living", podId: "pod-echo", tier: "GROWTH", shift: "sh-gen",
    description: "Lighting and decor.",
    processes: [
      { process: "pr-cs", calendar: "ALL_DAYS_EXCEPT_PUBLIC_HOLIDAYS", owners: ["emp-arjun"] },
      { process: "pr-acc", calendar: "WEEKDAYS_ONLY", owners: ["emp-arjun"] },
      { process: "pr-ndr", calendar: "SUNDAY_AND_PUBLIC_HOLIDAYS_OFF", owners: ["emp-arjun"] },
    ] },
  { id: "br-marigold", code: "MH", name: "Marigold Home", podId: "pod-echo", tier: "STARTER", shift: "sh-gen",
    description: "Home textiles.",
    processes: [
      { process: "pr-cs", calendar: "SUNDAY_AND_PUBLIC_HOLIDAYS_OFF", owners: ["emp-sneha"] },
      { process: "pr-ndr", calendar: "WEEKDAYS_ONLY", owners: ["emp-sneha"] },
    ] },
  { id: "br-terra", code: "TP", name: "Terra Pots", podId: "pod-echo", tier: "STARTER", shift: "sh-gen",
    description: "Planters and garden goods.",
    processes: [
      { process: "pr-cs", calendar: "SUNDAY_AND_PUBLIC_HOLIDAYS_OFF", owners: ["emp-vikram"] },
      { process: "pr-ndr", calendar: "WEEKDAYS_ONLY", owners: ["emp-vikram"] },
    ] },

  // ======================= MULTI-RESOURCE (6) =======================
  { id: "br-aurea", code: "AJ", name: "Aurea Jewels", podId: "pod-alpha", tier: "GROWTH", shift: "sh-gen",
    description: "Fine jewellery. Three employees, each owning a different process - the separate-process pattern.",
    processes: [
      { process: "pr-cs", calendar: "ALL_DAYS_EXCEPT_PUBLIC_HOLIDAYS", owners: ["emp-pooja"] },
      { process: "pr-acc", calendar: "SUNDAY_AND_PUBLIC_HOLIDAYS_OFF", owners: ["emp-tanvi"] },
      { process: "pr-ndr", calendar: "WEEKDAYS_ONLY", owners: ["emp-aditya"] },
    ] },
  { id: "br-solace", code: "SS", name: "Solace Sleep", podId: "pod-bravo", tier: "GROWTH", shift: "sh-gen",
    description: "Mattresses and sleep tech. Three employees on three processes, including a specialist escalations desk.",
    processes: [
      { process: "pr-cs", calendar: "ALL_DAYS_EXCEPT_PUBLIC_HOLIDAYS", owners: ["emp-neha"] },
      { process: "pr-ndr", calendar: "WEEKDAYS_ONLY", owners: ["emp-omkar"] },
      { process: "pr-esc", calendar: "WEEKDAYS_ONLY", shift: "sh-late", owners: ["emp-ananya"], notes: "Specialist escalations desk - only three employees company-wide hold the ESC skill." },
    ] },
  { id: "br-harbour", code: "HP", name: "Harbour Pets", podId: "pod-delta", tier: "GROWTH", shift: "sh-gen",
    description: "Pet nutrition. Two employees on two processes.",
    processes: [
      { process: "pr-cs", calendar: "ALL_DAYS_EXCEPT_PUBLIC_HOLIDAYS", owners: ["emp-deepika"] },
      { process: "pr-acc", calendar: "SUNDAY_AND_PUBLIC_HOLIDAYS_OFF", owners: ["emp-sneha"] },
    ] },
  { id: "br-ironpeak", code: "IN", name: "Ironpeak Nutrition", podId: "pod-foxtrot", tier: "ENTERPRISE", shift: "sh-gen",
    description: "Enterprise sports nutrition account. Support is shared by three agents on a 365-day calendar; escalations are carried by a single specialist.",
    processes: [
      { process: "pr-cs", calendar: "ALL_DAYS_365", minStaff: 2, minStaffWeekend: 1, owners: ["emp-ishita", "emp-manav", "emp-rhea"], notes: "Two agents on weekdays, one at weekends, shared by three assigned employees." },
      { process: "pr-esc", calendar: "ALL_DAYS_365", shift: "sh-late", owners: ["emp-karthik"], notes: "365-day escalations carried by one specialist - a deliberate single point of failure." },
    ] },
  { id: "br-peakform", code: "PL", name: "Peakform Labs", podId: "pod-foxtrot", tier: "ENTERPRISE", shift: "sh-gen",
    description: "Enterprise supplements account with a Monday ticket peak, configured as a recurring coverage override.",
    processes: [
      { process: "pr-cs", calendar: "ALL_DAYS_EXCEPT_PUBLIC_HOLIDAYS", minStaff: 2, owners: ["emp-zoya", "emp-nitin", "emp-aparna"], notes: "Two agents normally, three every Monday via a coverage override." },
    ] },
  { id: "br-vireo", code: "VO", name: "Vireo Organics", podId: "pod-foxtrot", tier: "GROWTH", shift: "sh-gen",
    description: "Organic groceries. Three employees on three processes.",
    processes: [
      { process: "pr-cs", calendar: "ALL_DAYS_EXCEPT_PUBLIC_HOLIDAYS", owners: ["emp-siddharth"] },
      { process: "pr-acc", calendar: "SUNDAY_AND_PUBLIC_HOLIDAYS_OFF", owners: ["emp-vikram"] },
      { process: "pr-ret", calendar: "WEEKDAYS_ONLY", owners: ["emp-nikhil"] },
    ] },
];

/** Derived: flat brand rows. */
export const BRANDS = BRAND_SPECS.map((b) => ({
  id: b.id, code: b.code, name: b.name, podId: b.podId, tier: b.tier, description: b.description,
}));

/** Derived: flat brand-process rows, with deterministic ids `bp-<brand>-<proc>`. */
export const BRAND_PROCESSES = BRAND_SPECS.flatMap((b) =>
  b.processes.map((p) => ({
    id: `bp-${b.id.replace(/^br-/, "")}-${p.process.replace(/^pr-/, "")}`,
    brandId: b.id,
    processId: p.process,
    shiftId: p.shift ?? b.shift,
    calendarType: p.calendar,
    customOperatingDays: p.custom ?? "1,2,3,4,5",
    minStaffPerDay: p.minStaff ?? 1,
    minStaffWeekend: p.minStaffWeekend ?? null,
    requiresDedicatedAgent: null as boolean | null,
    notes: p.notes ?? null,
  })),
);

/** Derived: assignments, from the same owner lists. They cannot disagree. */
export const ASSIGNMENT_ROWS = BRAND_SPECS.flatMap((b) =>
  b.processes.flatMap((p) =>
    p.owners.map((employeeId) => ({
      employeeId,
      brandProcessId: `bp-${b.id.replace(/^br-/, "")}-${p.process.replace(/^pr-/, "")}`,
    })),
  ),
);

/**
 * Generic process capability, used for backup recommendations and backfill.
 * ESC is deliberately scarce: only Ananya, Ishita and Karthik hold it, which
 * is what makes the escalations desks a genuine operational risk rather than a
 * theoretical one.
 */
export const SKILLS: Record<string, { process: string; level: number }[]> = {
  "emp-ananya": [{ process: "pr-esc", level: 3 }, { process: "pr-cs", level: 3 }, { process: "pr-ret", level: 2 }],
  "emp-rohit": [{ process: "pr-cs", level: 3 }, { process: "pr-acc", level: 3 }, { process: "pr-ndr", level: 2 }],
  "emp-meera": [{ process: "pr-cs", level: 3 }, { process: "pr-ndr", level: 3 }],
  "emp-faizan": [{ process: "pr-cs", level: 3 }, { process: "pr-ndr", level: 2 }, { process: "pr-acc", level: 2 }],
  "emp-tanvi": [{ process: "pr-acc", level: 3 }, { process: "pr-cs", level: 2 }, { process: "pr-ret", level: 2 }],
  "emp-aditya": [{ process: "pr-ndr", level: 3 }, { process: "pr-cs", level: 2 }, { process: "pr-ret", level: 3 }],
  "emp-nikhil": [{ process: "pr-ret", level: 3 }, { process: "pr-cs", level: 3 }, { process: "pr-acc", level: 2 }],
  "emp-pallavi": [{ process: "pr-cs", level: 3 }, { process: "pr-acc", level: 3 }, { process: "pr-ret", level: 3 }],
  "emp-sahil": [{ process: "pr-cs", level: 3 }, { process: "pr-ndr", level: 3 }],
  "emp-ritika": [{ process: "pr-cs", level: 3 }, { process: "pr-ret", level: 2 }, { process: "pr-acc", level: 2 }],
  "emp-omkar": [{ process: "pr-ndr", level: 3 }, { process: "pr-cs", level: 2 }, { process: "pr-acc", level: 2 }],
  "emp-shalini": [{ process: "pr-acc", level: 3 }, { process: "pr-cs", level: 3 }, { process: "pr-ndr", level: 2 }],
  "emp-devansh": [{ process: "pr-cs", level: 3 }, { process: "pr-acc", level: 3 }],
  "emp-anjali": [{ process: "pr-cs", level: 3 }, { process: "pr-ndr", level: 3 }],
  "emp-harshit": [{ process: "pr-ndr", level: 3 }, { process: "pr-cs", level: 3 }],
  "emp-rahul": [{ process: "pr-cs", level: 3 }, { process: "pr-ndr", level: 3 }, { process: "pr-acc", level: 2 }],
  "emp-swati": [{ process: "pr-cs", level: 3 }, { process: "pr-ndr", level: 3 }],
  "emp-imran": [{ process: "pr-cs", level: 3 }, { process: "pr-acc", level: 3 }, { process: "pr-ndr", level: 3 }],
  "emp-kavya": [{ process: "pr-cs", level: 3 }, { process: "pr-acc", level: 3 }, { process: "pr-ndr", level: 2 }],
  "emp-yash": [{ process: "pr-cs", level: 3 }, { process: "pr-ndr", level: 3 }, { process: "pr-acc", level: 2 }],
  "emp-deepika": [{ process: "pr-acc", level: 3 }, { process: "pr-cs", level: 3 }, { process: "pr-ret", level: 2 }],
  "emp-arjun": [{ process: "pr-cs", level: 3 }, { process: "pr-acc", level: 3 }, { process: "pr-ndr", level: 3 }],
  "emp-sneha": [{ process: "pr-cs", level: 3 }, { process: "pr-ndr", level: 3 }, { process: "pr-ret", level: 2 }],
  "emp-vikram": [{ process: "pr-cs", level: 3 }, { process: "pr-ndr", level: 3 }],
  "emp-karthik": [{ process: "pr-esc", level: 2 }, { process: "pr-cs", level: 3 }, { process: "pr-ndr", level: 2 }],
  "emp-ishita": [{ process: "pr-esc", level: 3 }, { process: "pr-cs", level: 3 }, { process: "pr-acc", level: 2 }],
  "emp-manav": [{ process: "pr-cs", level: 3 }, { process: "pr-ndr", level: 2 }],
  "emp-rhea": [{ process: "pr-cs", level: 3 }, { process: "pr-ret", level: 3 }],
  "emp-siddharth": [{ process: "pr-cs", level: 3 }, { process: "pr-ndr", level: 3 }],
  "emp-aparna": [{ process: "pr-cs", level: 3 }, { process: "pr-ret", level: 3 }, { process: "pr-acc", level: 2 }],
  "emp-zoya": [{ process: "pr-cs", level: 3 }, { process: "pr-acc", level: 2 }],
  "emp-nitin": [{ process: "pr-cs", level: 3 }, { process: "pr-ndr", level: 2 }],
  "emp-pooja": [{ process: "pr-acc", level: 3 }, { process: "pr-cs", level: 2 }],
  "emp-neha": [{ process: "pr-ret", level: 3 }, { process: "pr-cs", level: 2 }, { process: "pr-acc", level: 2 }],

  // Bench. Broad support cover. Only the bench lead holds Escalations, which
  // keeps that skill scarce: four people company-wide for two desks.
  "emp-ira": [{ process: "pr-cs", level: 3 }, { process: "pr-ndr", level: 3 }, { process: "pr-acc", level: 2 }, { process: "pr-esc", level: 2 }],
  "emp-vedant": [{ process: "pr-cs", level: 3 }, { process: "pr-acc", level: 3 }, { process: "pr-ndr", level: 2 }],
  "emp-simran": [{ process: "pr-cs", level: 3 }, { process: "pr-ndr", level: 3 }],
  "emp-joel": [{ process: "pr-cs", level: 3 }, { process: "pr-acc", level: 3 }, { process: "pr-ndr", level: 2 }],
  "emp-prisha": [{ process: "pr-cs", level: 2 }, { process: "pr-ndr", level: 3 }, { process: "pr-ret", level: 3 }],
};

export const WEEKLY_OFF_RULES = [
  { employeeId: "emp-devansh", dayOfWeek: 0, kind: "FIXED" },
  { employeeId: "emp-meera", dayOfWeek: 0, kind: "FIXED" },
  { employeeId: "emp-anjali", dayOfWeek: 2, kind: "FIXED" },
  { employeeId: "emp-tanvi", dayOfWeek: 6, kind: "PREFERRED" },
  { employeeId: "emp-pooja", dayOfWeek: 6, kind: "PREFERRED" },
  { employeeId: "emp-aparna", dayOfWeek: 0, kind: "PREFERRED" },
  { employeeId: "emp-vikram", dayOfWeek: 1, kind: "PREFERRED" },
  { employeeId: "emp-siddharth", dayOfWeek: 5, kind: "PREFERRED" },
  { employeeId: "emp-faizan", dayOfWeek: 5, kind: "PREFERRED" },
];

export const PUBLIC_HOLIDAYS = [
  { date: "2026-01-01", name: "New Year's Day", isOptional: true },
  { date: "2026-01-26", name: "Republic Day", isOptional: false },
  { date: "2026-03-04", name: "Holi", isOptional: false },
  { date: "2026-03-26", name: "Ram Navami (restricted)", isOptional: true },
  { date: "2026-04-03", name: "Good Friday", isOptional: false },
  { date: "2026-05-01", name: "May Day (restricted)", isOptional: true },
  { date: "2026-08-15", name: "Independence Day", isOptional: false },
  { date: "2026-10-02", name: "Gandhi Jayanti", isOptional: false },
  { date: "2026-10-20", name: "Dussehra", isOptional: false },
  { date: "2026-11-08", name: "Diwali", isOptional: false },
  { date: "2026-11-09", name: "Govardhan Puja (restricted)", isOptional: true },
  { date: "2026-12-25", name: "Christmas Day", isOptional: false },
];

/**
 * Leave book for March 2026.
 *
 * Note the PENDING rows. Ananya's emergency request is the designed
 * "handling a change after generation" demonstration: March is feasible while
 * it sits pending, and approving it creates a genuine, unresolvable gap on
 * Ironpeak's 365-day escalations desk because the only two other ESC-trained
 * employees are already away on those exact dates.
 */
export const LEAVE_REQUESTS = [
  { id: "lv-ishita-mar", employeeId: "emp-ishita", startDate: "2026-03-23", endDate: "2026-03-31", type: "PLANNED", status: "APPROVED", reason: "Annual leave, booked in January" },
  { id: "lv-karthik-mar", employeeId: "emp-karthik", startDate: "2026-03-14", endDate: "2026-03-15", type: "COMP_OFF", status: "APPROVED", reason: "Comp-off earned covering Republic Day" },
  { id: "lv-ira-mar", employeeId: "emp-ira", startDate: "2026-03-25", endDate: "2026-03-27", type: "PLANNED", status: "APPROVED", reason: "Annual leave" },
  { id: "lv-ananya-mar", employeeId: "emp-ananya", startDate: "2026-03-25", endDate: "2026-03-27", type: "EMERGENCY", status: "PENDING", reason: "Family emergency, awaiting approval" },
  { id: "lv-rohit-mar", employeeId: "emp-rohit", startDate: "2026-03-10", endDate: "2026-03-12", type: "PLANNED", status: "APPROVED", reason: "Wedding in the family" },
  { id: "lv-anjali-mar", employeeId: "emp-anjali", startDate: "2026-03-05", endDate: "2026-03-06", type: "PLANNED", status: "APPROVED", reason: "Personal" },
  { id: "lv-swati-mar", employeeId: "emp-swati", startDate: "2026-03-02", endDate: "2026-03-02", type: "SICK", status: "APPROVED", reason: "Reported sick" },
  { id: "lv-pallavi-mar", employeeId: "emp-pallavi", startDate: "2026-03-25", endDate: "2026-03-27", type: "PLANNED", status: "APPROVED", reason: "Annual leave" },
  { id: "lv-manav-mar", employeeId: "emp-manav", startDate: "2026-03-11", endDate: "2026-03-12", type: "PLANNED", status: "APPROVED", reason: "Annual leave" },
  { id: "lv-harshit-mar", employeeId: "emp-harshit", startDate: "2026-03-09", endDate: "2026-03-10", type: "PLANNED", status: "APPROVED", reason: "Annual leave" },
  { id: "lv-tanvi-mar", employeeId: "emp-tanvi", startDate: "2026-03-30", endDate: "2026-03-31", type: "PLANNED", status: "APPROVED", reason: "Annual leave" },
  { id: "lv-imran-mar", employeeId: "emp-imran", startDate: "2026-03-23", endDate: "2026-03-24", type: "PLANNED", status: "APPROVED", reason: "Annual leave" },
  { id: "lv-vikram-mar", employeeId: "emp-vikram", startDate: "2026-03-13", endDate: "2026-03-13", type: "PLANNED", status: "APPROVED", reason: "Personal" },
  { id: "lv-kavya-mar", employeeId: "emp-kavya", startDate: "2026-03-18", endDate: "2026-03-19", type: "PLANNED", status: "PENDING", reason: "Requested, not yet approved" },
  { id: "lv-omkar-apr", employeeId: "emp-omkar", startDate: "2026-04-06", endDate: "2026-04-08", type: "PLANNED", status: "APPROVED", reason: "Annual leave, next month" },
];

export const COMP_OFFS = [
  { id: "co-swati-1", employeeId: "emp-swati", earnedOn: "2026-01-26", expiresOn: "2026-04-26", consumedOn: null, status: "AVAILABLE", reason: "Worked Republic Day on the 365-day Nimbus desk" },
  { id: "co-ishita-1", employeeId: "emp-ishita", earnedOn: "2026-01-26", expiresOn: "2026-04-26", consumedOn: null, status: "AVAILABLE", reason: "Worked Republic Day on Ironpeak support" },
  { id: "co-karthik-1", employeeId: "emp-karthik", earnedOn: "2026-01-26", expiresOn: "2026-04-26", consumedOn: "2026-03-14", status: "CONSUMED", reason: "Worked Republic Day on the escalations desk" },
  { id: "co-karthik-2", employeeId: "emp-karthik", earnedOn: "2026-02-14", expiresOn: "2026-05-14", consumedOn: "2026-03-15", status: "CONSUMED", reason: "Worked a Saturday escalation surge" },
  { id: "co-rhea-1", employeeId: "emp-rhea", earnedOn: "2026-02-21", expiresOn: "2026-05-21", consumedOn: null, status: "AVAILABLE", reason: "Weekend cover on Ironpeak" },
  { id: "co-imran-1", employeeId: "emp-imran", earnedOn: "2026-02-08", expiresOn: "2026-05-08", consumedOn: null, status: "AVAILABLE", reason: "Weekend cover on Cobalt Tech" },
  { id: "co-nitin-1", employeeId: "emp-nitin", earnedOn: "2026-02-22", expiresOn: "2026-05-22", consumedOn: null, status: "AVAILABLE", reason: "Weekend cover on Peakform" },
];

export const AVAILABILITY_EXCEPTIONS = [
  { id: "ae-nitin-1", employeeId: "emp-nitin", date: "2026-03-13", status: "UNAVAILABLE", reason: "Court summons, confirmed unavailable" },
];

export const COVERAGE_OVERRIDES = [
  { id: "cov-pl-mon", brandProcessId: "bp-peakform-cs", dayOfWeek: 1, date: null, minStaff: 3, note: "Monday ticket peak - the client has contracted three agents" },
  { id: "cov-in-sale", brandProcessId: "bp-ironpeak-cs", dayOfWeek: null, date: "2026-03-09", minStaff: 3, note: "Flash sale day - an extra agent is contracted" },
];

/** What each designed scenario proves. Surfaced on the dashboard. */
export const SCENARIOS = [
  { key: "single-resource-365", title: "Single-resource brand on a 365-day calendar",
    detail: "Nimbus Audio support runs 365 days and Swati Gokhale is its only assigned employee. She still has a statutory weekly off, so the engine must bring in a trained backup on exactly those days and report it as a deviation. Proves a single-resource brand cannot silently become uncovered." },
  { key: "fixed-off-vs-calendar", title: "Contractual weekly off colliding with a client calendar",
    detail: "Anjali Pillai has a contractual fixed Tuesday off while Zest Beverages NDR operates Tuesday to Saturday. A fixed off is a hard constraint the engine may not move, so every Tuesday needs early-shift backup cover." },
  { key: "multi-resource-absorb", title: "Multi-resource brand absorbing an absence",
    detail: "Ironpeak support needs two agents on weekdays and has three assigned. When Manav Kapoor is on leave on 11-12 March the remaining two hold the line with no intervention. Blast Radius reports this as ABSORBED." },
  { key: "enterprise-strain", title: "Enterprise account under sustained absence",
    detail: "Ishita Chaudhary is away 23-31 March, so Ironpeak support runs on two of its three agents for nine days while still owing the client two agents every weekday. Their weekly offs have to be covered from the bench, which surfaces in Workforce Fairness as a workload and consecutive-days strain." },
  { key: "monday-peak", title: "Recurring per-weekday coverage requirement",
    detail: "Peakform Labs support needs two agents normally but three every Monday, configured as a recurring coverage override rather than in code." },
  { key: "sole-owner-leave", title: "Sole owner of a brand on approved leave",
    detail: "Rohit Deshmukh owns all three Thread Theory processes and is on approved leave 10-12 March. Every one of those brand-process days needs a trained backup, which the engine finds and flags." },
  { key: "bench-cover", title: "Backup cover drawn from the float bench",
    detail: "Every client-facing agent owns a dedicated support desk, so none of them can cover a second one in the same window. The five-person Shared Services Bench exists for exactly this. Watch the Coverage Heatmap for amber 'Backup cover' cells and the Conflict Centre for the matching I02 deviations." },
  { key: "scarce-skill-infeasible", title: "Genuine infeasibility - the escalations desk",
    detail: "There are two escalation desks - Solace Sleep (weekdays) and Ironpeak (365 days) - and only four employees company-wide trained to run them: Ananya, Ishita, Karthik and bench lead Ira. Both desks need undivided attention in the same late-shift window, so one person can never cover both. Ishita is away 23-31 March and Ira 25-27 March, which still leaves Ananya and Karthik, one per desk. Ananya has a PENDING emergency request for 25-27 March. Approve it in Leave Management and regenerate: Karthik alone is left for two simultaneous dedicated desks, so one client loses cover on each of 25, 26 and 27 March. The engine refuses to produce a valid-looking roster and explains exactly which constraints collide. This is the 'handling a change after generation' demonstration." },
];
