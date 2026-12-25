// Canonical NAACLS/MLS institutional email domains used by both the SPA and learner-api Worker.
// Sources: NAACLS faculty/program directories and MLS Programs Directory.
// Consumer email providers (e.g., gmail.com) are excluded.
// Total institutional domains: 466 (383 .edu, 83 non-.edu)
export const ALLOWED_EDUCATOR_DOMAINS: readonly string[] = [
  'aacc.edu',
  'abtech.edu',
  'acphs.edu',
  'actx.edu',
  'ahn.org',
  'ahu.edu',
  'akronchildrens.org',
  'alamancecc.edu',
  'alamo.edu',
  'alaska.edu',
  'albemarle.edu',
  'alextech.edu',
  'allegany.edu',
  'allencollege.edu',
  'andrews.edu',
  'apsu.edu',
  'arapahoe.edu',
  'armc.sbcounty.gov',
  'army.mil',
  'aspirus.org',
  'astate.edu',
  'asu.edu',
  'asub.edu',
  'asurams.edu',
  'atriumhealth.org',
  'augusta.edu',
  'aum.edu',
  'austincc.edu',
  'baptist-health.org',
  'baptistfirst.org',
  'baptistu.edu',
  'barry.edu',
  'bartonccc.edu',
  'bcc.cuny.edu',
  'beaufortccc.edu',
  'bgsu.edu',
  'bhcc.edu',
  'bhs1.org',
  'bismarckstate.edu',
  'bjc.org',
  'blackhawk.edu',
  'bmhcc.org',
  'brcn.edu',
  'bridgeport.edu',
  'bridgevalley.edu',
  'bristolcc.edu',
  'brooklinecollege.edu',
  'bswhealth.org',
  'bucks.edu',
  'buffalo.edu',
  'byu.edu',
  'calhoun.edu',
  'calstatela.edu',
  'cambridgehealth.edu',
  'canyons.edu',
  'caspercollege.edu',
  'ccac.edu',
  'ccbcmd.edu',
  'cccneb.edu',
  'ccf.org',
  'cchmc.org',
  'ccmhhealth.com',
  'ccp.edu',
  'ccri.edu',
  'ccsnh.edu',
  'centenaryuniversity.edu',
  'centrahealth.com',
  'centralaz.edu',
  'centralgatech.edu',
  'chattahoocheetech.edu',
  'chattanoogastate.edu',
  'chop.edu',
  'cincinnatistate.edu',
  'clarkstate.edu',
  'cnm.edu',
  'coastalalabama.edu',
  'coastalcarolina.edu',
  'colin.edu',
  'coloradomesa.edu',
  'columbiastate.edu',
  'commonspirit.org',
  'conemaugh.org',
  'corewellhealth.org',
  'coxhealth.com',
  'cpcc.edu',
  'cptc.edu',
  'cscc.edu',
  'cshs.org',
  'csi.cuny.edu',
  'csmd.edu',
  'csn.edu',
  'csudh.edu',
  'ctcd.edu',
  'cv.edu',
  'cvtc.edu',
  'dallascollege.edu',
  'daltonstate.edu',
  'davidsondavie.edu',
  'dcc.edu',
  'delmar.edu',
  'dhha.org',
  'dmacc.edu',
  'dmc.org',
  'dtcc.edu',
  'easternflorida.edu',
  'ecc.edu',
  'ecu.edu',
  'edisonohio.edu',
  'eisenhowerhealth.org',
  'eku.edu',
  'elgin.edu',
  'emich.edu',
  'emoryhealthcare.org',
  'endeavorhealth.org',
  'epcc.edu',
  'etbu.edu',
  'farmingdale.edu',
  'faytechcc.edu',
  'fdtc.edu',
  'ferris.edu',
  'fgcu.edu',
  'fhda.edu',
  'flc.losrios.edu',
  'fletcher.edu',
  'fortiscollege.edu',
  'franciscanalliance.org',
  'franu.edu',
  'fscj.edu',
  'fvcc.edu',
  'fvtc.edu',
  'gadsdenstate.edu',
  'gcu.edu',
  'geisinger.edu',
  'georgiasouthern.edu',
  'gptc.edu',
  'grayson.edu',
  'gshvin.org',
  'gtc.edu',
  'guthrie.org',
  'gvltec.edu',
  'gvsu.edu',
  'gwu.edu',
  'hacc.edu',
  'hagerstowncc.edu',
  'halifaxcc.edu',
  'harcum.edu',
  'hawaii.edu',
  'hawkeyecollege.edu',
  'hcahealthcare.com',
  'hccfl.edu',
  'hccs.edu',
  'hcmed.org',
  'health.mil',
  'health.slu.edu',
  'hgtc.edu',
  'hhs.texas.gov',
  'hmhn.org',
  'houstonmethodist.org',
  'howard.edu',
  'hsc.wvu.edu',
  'icc.edu',
  'iecc.edu',
  'ilstu.edu',
  'indianarmc.org',
  'indianhills.edu',
  'inova.org',
  'intersg.edu',
  'iowacentral.edu',
  'irsc.edu',
  'isu.edu',
  'iu.edu',
  'iuhealth.org',
  'iupui.edu',
  'ivytech.edu',
  'jalc.edu',
  'jax.ufl.edu',
  'jefferson.edu',
  'jeffersonstate.edu',
  'jscc.edu',
  'ju.edu.jo',
  'kcc.edu',
  'kctcs.edu',
  'keiseruniversity.edu',
  'kirkwood.edu',
  'kumc.edu',
  'labcorp.com',
  'ladelta.edu',
  'lakeareatech.edu',
  'latech.edu',
  'laurelridge.edu',
  'lcmh.com',
  'lexhealth.org',
  'lifespan.org',
  'liu.edu',
  'llu.edu',
  'lmunet.edu',
  'lonestar.edu',
  'lorainccc.edu',
  'lsc.edu',
  'lssc.edu',
  'lsua.edu',
  'lsuhs.edu',
  'lsuhsc.edu',
  'luc.edu',
  'macc.edu',
  'madisoncollege.edu',
  'cfcc.edu',
  'maine.edu',
  'manhattantech.edu',
  'marist.edu',
  'marquette.edu',
  'marshall.edu',
  'matc.edu',
  'mayo.edu',
  'mc3.edu',
  'mccc.edu',
  'mchs.edu',
  'mclennan.edu',
  'mcleodhealth.org',
  'mcneese.edu',
  'mdanderson.org',
  'mdc.edu',
  'med.unc.edu',
  'med.uvm.edu',
  'mercy.com',
  'mercy.edu',
  'mercy.net',
  'meridiancc.edu',
  'metro.inter.edu',
  'mgccc.edu',
  'middlesex.edu',
  'midlandstech.edu',
  'minnesota.edu',
  'minnesotanorth.edu',
  'mitchelltech.edu',
  'mnwest.edu',
  'monroecc.edu',
  'montana.edu',
  'morainepark.edu',
  'morgan.edu',
  'morningside.edu',
  'mpcc.edu',
  'mscc.edu',
  'msdelta.edu',
  'msu.edu',
  'msudenver.edu',
  'mtc.edu',
  'mtu.edu',
  'mylrh.org',
  'navarrocollege.edu',
  'naz.edu',
  'ncc.edu',
  'ndu.edu.lb',
  'neit.edu',
  'nemcc.edu',
  'neo.edu',
  'neumann.edu',
  'newhaven.edu',
  'newriver.edu',
  'nhcc.edu',
  'nic.edu',
  'niu.edu',
  'nkch.org',
  'nmhs.net',
  'nmhs.org',
  'nmu.edu',
  'northark.edu',
  'northeaststate.edu',
  'northgatech.edu',
  'northshore.org',
  'northwoodtech.edu',
  'np.edu',
  'nsuok.edu',
  'ntc.edu',
  'ntcc.edu',
  'nvcc.edu',
  'nwfsc.edu',
  'nwhealth.edu',
  'nwtc.edu',
  'nymc.edu',
  'nyp.org',
  'oakton.edu',
  'oc.edu',
  'odu.edu',
  'oit.edu',
  'onu.edu',
  'orlandohealth.com',
  'osfhealthcare.org',
  'osumc.edu',
  'otc.edu',
  'owensborohealth.org',
  'panola.edu',
  'parkview.com',
  'partners.org',
  'path.utah.edu',
  'pcc.edu',
  'pccua.edu',
  'pcom.edu',
  'pennmedicine.upenn.edu',
  'pennstatehealth.psu.edu',
  'phoenixcollege.edu',
  'piedmont.org',
  'pierpont.edu',
  'pima.edu',
  'powershealth.org',
  'prcc.edu',
  'providence.org',
  'psu.edu',
  'pucpr.edu',
  'qu.edu.qa',
  'racc.edu',
  'radford.edu',
  'raritanval.edu',
  'rasmussen.edu',
  'reynolds.edu',
  'roanestate.edu',
  'rochesterregional.org',
  'rose.edu',
  'rush.edu',
  'rwjbh.org',
  'saint-lukes.org',
  'saintfrancis.com',
  'saintpaul.edu',
  'salisbury.edu',
  'salud.unm.edu',
  'sandhills.edu',
  'sanfordhealth.org',
  'sbch.org',
  'sccc.edu',
  'sccnc.edu',
  'sccsc.edu',
  'scrippshealth.org',
  'sdccd.edu',
  'sdstate.edu',
  'sehcollege.edu',
  'sentara.com',
  'sf.edu',
  'sfcollege.edu',
  'sfsu.edu',
  'shawnee.edu',
  'sheltonstate.edu',
  'shoreline.edu',
  'shp.rutgers.edu',
  'sinclair.edu',
  'sjcd.edu',
  'sjsu.edu',
  'slu.edu',
  'solacc.edu',
  'southcentral.edu',
  'southeast.edu',
  'southeasterntech.edu',
  'southernregional.edu',
  'southernwv.edu',
  'southwest.tn.edu',
  'src.edu',
  'sscok.edu',
  'ssmhealth.com',
  'starkstate.edu',
  'stcc.edu',
  'stcloudstate.edu',
  'stelizabeth.com',
  'stevenson.edu',
  'stjohns.edu',
  'stlcc.edu',
  'stonybrook.edu',
  'sunybroome.edu',
  'sunydutchess.edu',
  'sunyorange.edu',
  'susla.edu',
  'svsu.edu',
  'swccd.edu',
  'swic.edu',
  'swosu.edu',
  'swtc.edu',
  'tamucc.edu',
  'tarleton.edu',
  'tcc.edu',
  'tctc.edu',
  'tgh.org',
  'thomasu.edu',
  'tjc.edu',
  'tm.edu',
  'tmh.org',
  'towerhealth.org',
  'tri-c.edu',
  'tridenttech.edu',
  'trinitycollegeqc.edu',
  'tsc.edu',
  'tsu.edu',
  'ttuhsc.edu',
  'tulsacc.edu',
  'txstate.edu',
  'uab.edu',
  'uagm.edu',
  'uams.edu',
  'uc.edu',
  'ucdavis.edu',
  'ucf.edu',
  'uchealth.org',
  'uci.edu',
  'uconn.edu',
  'ucsd.edu',
  'udel.edu',
  'uhkc.org',
  'uiowa.edu',
  'uis.edu',
  'uky.edu',
  'ulm.edu',
  'umassd.edu',
  'umc.edu',
  'uml.edu',
  'umn.edu',
  'und.edu',
  'unh.edu',
  'unitedregional.org',
  'unm.edu',
  'unmc.edu',
  'upmc.edu',
  'upr.edu',
  'upstate.edu',
  'urmc.rochester.edu',
  'usm.edu',
  'utahtech.edu',
  'utep.edu',
  'uthsc.edu',
  'uthscsa.edu',
  'utmb.edu',
  'utmck.edu',
  'utoledo.edu',
  'utrgv.edu',
  'uw.edu',
  'uwf.edu',
  'uwm.edu',
  'uwsp.edu',
  'uwyo.edu',
  'va.gov',
  'valleyhealth.com',
  'valpo.edu',
  'vcu.edu',
  'virginiawestern.edu',
  'volstate.edu',
  'vumc.org',
  'waketech.edu',
  'wallacestate.edu',
  'wayne.edu',
  'waynecc.edu',
  'wcc.vccs.edu',
  'wdt.edu',
  'weber.edu',
  'wellspan.org',
  'westerntc.edu',
  'westgatech.edu',
  'westliberty.edu',
  'wichita.edu',
  'wiregrass.edu',
  'wncc.edu',
  'wpcc.edu',
  'wright.edu',
  'wscc.edu',
  'wssu.edu',
  'wvc.edu',
  'xula.edu',
  'york.cuny.edu',
  'yorktech.edu',
  'ysu.edu',
  'zanestate.edu',
] as const;

const STUDENT_SUBDOMAIN_RE =
  /(?:^|\.)(?:student|students|alumni|alum|ugrad|undergrad|learners|guest|stu|stumail|mymail|buckeyemail|scarletmail|knights)\./i;

/**
 * Checks whether a verified email belongs to an institutional domain (*.edu or allowlist),
 * including student subdomains (used for Learner course enrollment access).
 */
export function isInstitutionalEmail(
  email: string,
  allowlist: readonly string[] = ALLOWED_EDUCATOR_DOMAINS,
): boolean {
  const normalized = email.trim().toLowerCase();
  const parts = normalized.split('@');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return false;
  const domain = parts[1];
  if (domain === 'edu' || domain.endsWith('.edu')) return true;
  for (const rawRule of allowlist) {
    const rule = rawRule.trim().toLowerCase();
    if (!rule) continue;
    if (rule.startsWith('@')) {
      const cleanDomain = rule.slice(1);
      if (cleanDomain && (domain === cleanDomain || domain.endsWith('.' + cleanDomain))) {
        return true;
      }
    } else if (rule.includes('@')) {
      if (normalized === rule) return true;
    } else if (domain === rule || domain.endsWith('.' + rule)) {
      return true;
    }
  }
  return false;
}

/**
 * Shared educator email verification rule used by both the Educator SPA and learner-api Worker.
 * Accepts verified *.edu addresses and any domain/email matched by the provided allowlist
 * (supporting exact emails, bare domains, @domain suffixes, and subdomains),
 * while rejecting generic student/alumni subdomains unless explicitly allowlisted.
 */
export function isVerifiedEducatorEmail(
  email: string,
  allowlist: readonly string[] = ALLOWED_EDUCATOR_DOMAINS,
  options?: { autoAllowEdu?: boolean },
): boolean {
  const autoAllowEdu = options?.autoAllowEdu ?? true;
  const normalized = email.trim().toLowerCase();
  const parts = normalized.split('@');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return false;
  const domain = parts[1];
  const isStudentSubdomain = STUDENT_SUBDOMAIN_RE.test(domain);

  // 1. Explicit exact-email matches always win.
  for (const rawRule of allowlist) {
    const rule = rawRule.trim().toLowerCase();
    if (!rule || rule.startsWith('@') || !rule.includes('@')) continue;
    if (normalized === rule) return true;
  }

  // 2. Explicit exact-domain matches win over the generic student-subdomain denylist.
  for (const rawRule of allowlist) {
    const rule = rawRule.trim().toLowerCase();
    if (!rule) continue;
    if (rule.startsWith('@')) {
      const cleanDomain = rule.slice(1);
      if (cleanDomain && domain === cleanDomain) return true;
    } else if (!rule.includes('@') && domain === rule) {
      return true;
    }
  }

  // 3. Reject student/alumni/guest subdomains before generic .edu or parent-domain matching.
  if (isStudentSubdomain) return false;

  if (autoAllowEdu && (domain === 'edu' || domain.endsWith('.edu'))) return true;
  for (const rawRule of allowlist) {
    const rule = rawRule.trim().toLowerCase();
    if (!rule) continue;
    if (rule.startsWith('@')) {
      const cleanDomain = rule.slice(1);
      if (cleanDomain && domain.endsWith('.' + cleanDomain)) {
        return true;
      }
    } else if (!rule.includes('@') && domain.endsWith('.' + rule)) {
      return true;
    }
  }
  return false;
}

const BASIC_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MULTI_PART_SECOND_LEVEL = new Set(['edu', 'ac', 'gov', 'org', 'com', 'net', 'mil', 'co']);
const BLOCKED_ROOT_DOMAINS = new Set(['users.noreply.github.com']);

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

/**
 * Normalizes and validates an email address string.
 */
export function normalizeEmailAddress(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().toLowerCase();
  if (!cleaned || cleaned.length > 254 || hasControlChar(cleaned)) return null;
  if (!BASIC_EMAIL_RE.test(cleaned)) return null;
  return cleaned;
}

/**
 * Computes the institutional root domain while respecting multi-part public suffixes
 * (e.g., *.edu.jo, *.ac.uk, *.k12.<state>.us, *.sbcounty.gov).
 */
export function getInstitutionalRootDomain(domain: string): string | null {
  const cleaned = domain.trim().toLowerCase().replace(/^\.+|\.+$/g, '');
  if (!cleaned || BLOCKED_ROOT_DOMAINS.has(cleaned)) return null;
  const labels = cleaned.split('.');
  if (labels.length < 2 || labels.some((l) => !l)) return null;

  const tld = labels[labels.length - 1];
  const sld = labels[labels.length - 2];

  // *.k12.<2-letter-state>.us requires 4 labels
  if (labels.length >= 3 && tld === 'us' && sld.length === 2 && labels[labels.length - 3] === 'k12') {
    if (labels.length < 4) return null;
    return labels.slice(-4).join('.');
  }

  // Known regional gov suffixes (e.g., armc.sbcounty.gov) require 3 labels
  if (tld === 'gov' && sld === 'sbcounty') {
    if (labels.length < 3) return null;
    return labels.slice(-3).join('.');
  }

  // 2-letter ccTLD with common 2nd-level suffix (e.g., ju.edu.jo, ndu.edu.lb, ox.ac.uk)
  if (tld.length === 2 && MULTI_PART_SECOND_LEVEL.has(sld)) {
    if (labels.length < 3) return null;
    return labels.slice(-3).join('.');
  }

  return labels.slice(-2).join('.');
}

/**
 * Checks whether a student email matches an educator's verified email domain
 * via exact domain match, child subdomain match, or shared institutional root domain.
 */
export function emailsShareEducatorDomain(studentEmail: string, educatorEmail: string): boolean {
  const normStudent = normalizeEmailAddress(studentEmail);
  const normEducator = normalizeEmailAddress(educatorEmail);
  if (!normStudent || !normEducator) return false;

  const studentDomain = normStudent.slice(normStudent.lastIndexOf('@') + 1);
  const educatorDomain = normEducator.slice(normEducator.lastIndexOf('@') + 1);
  if (BLOCKED_ROOT_DOMAINS.has(studentDomain) || BLOCKED_ROOT_DOMAINS.has(educatorDomain)) {
    return false;
  }

  if (studentDomain === educatorDomain) return true;
  if (studentDomain.endsWith('.' + educatorDomain)) return true;

  const studentRoot = getInstitutionalRootDomain(studentDomain);
  const educatorRoot = getInstitutionalRootDomain(educatorDomain);
  return Boolean(studentRoot && educatorRoot && studentRoot === educatorRoot);
}

/**
 * Common consumer/personal, privacy, regional free, and ISP email providers
 * excluded from educator domain allowlist requests.
 */
export const CONSUMER_EMAIL_DOMAINS: ReadonlySet<string> = new Set([
  // Google
  'gmail.com',
  'googlemail.com',
  // Microsoft
  'outlook.com',
  'hotmail.com',
  'live.com',
  'msn.com',
  'outlook.co.uk',
  'hotmail.co.uk',
  'live.co.uk',
  // Yahoo / AOL
  'yahoo.com',
  'ymail.com',
  'rocketmail.com',
  'yahoo.co.uk',
  'yahoo.ca',
  'yahoo.co.jp',
  'yahoo.fr',
  'yahoo.de',
  'yahoo.in',
  'aol.com',
  'aim.com',
  // Apple
  'icloud.com',
  'me.com',
  'mac.com',
  // Privacy / independent
  'proton.me',
  'protonmail.com',
  'protonmail.ch',
  'pm.me',
  'tuta.com',
  'tuta.io',
  'tutanota.com',
  'tutanota.de',
  'keemail.me',
  'fastmail.com',
  'fastmail.fm',
  'hey.com',
  'duck.com',
  'zoho.com',
  'zohomail.com',
  'gmx.com',
  'gmx.net',
  'gmx.de',
  'web.de',
  'mail.com',
  'email.com',
  'inbox.com',
  'hushmail.com',
  'mailfence.com',
  'posteo.de',
  'posteo.net',
  'runbox.com',
  'startmail.com',
  'disroot.org',
  // Regional free providers
  'yandex.com',
  'yandex.ru',
  'ya.ru',
  'mail.ru',
  'bk.ru',
  'inbox.ru',
  'list.ru',
  'qq.com',
  '163.com',
  '126.com',
  'sina.com',
  'naver.com',
  'daum.net',
  'hanmail.net',
  'rediffmail.com',
  'orange.fr',
  'free.fr',
  'laposte.net',
  'libero.it',
  'virgilio.it',
  't-online.de',
  'seznam.cz',
  'wp.pl',
  'onet.pl',
  'o2.pl',
  // Major consumer ISPs
  'comcast.net',
  'xfinity.com',
  'verizon.net',
  'att.net',
  'sbcglobal.net',
  'bellsouth.net',
  'cox.net',
  'charter.net',
  'spectrum.net',
  'earthlink.net',
  'optonline.net',
  'optimum.net',
  'frontier.com',
  'windstream.net',
  'centurylink.net',
  'shaw.ca',
  'rogers.com',
  'bell.net',
  'telus.net',
  'sympatico.ca',
  'btinternet.com',
  'sky.com',
  'virginmedia.com',
  'talktalk.net',
]);

function isConsumerEmailDomain(domain: string): boolean {
  if (CONSUMER_EMAIL_DOMAINS.has(domain)) return true;
  for (const consumer of CONSUMER_EMAIL_DOMAINS) {
    if (domain.endsWith('.' + consumer)) return true;
  }
  return false;
}

/**
 * Returns deduplicated, sorted institutional domains extracted from GitHub-verified emails
 * that are eligible to be requested for the educator allowlist (excluding noreply, consumer,
 * student/alumni/guest subdomains, and already-allowlisted domains).
 */
export function getEligibleRequestDomains(
  verifiedEmails: readonly string[],
  extraAllowlist: readonly string[] = [],
  options: { autoAllowEdu?: boolean } = {},
): string[] {
  const domains = new Set<string>();
  for (const raw of verifiedEmails) {
    const email = normalizeEmailAddress(raw);
    if (!email) continue;
    const domain = email.slice(email.lastIndexOf('@') + 1);
    if (!domain) continue;
    if (BLOCKED_ROOT_DOMAINS.has(domain)) continue;
    if (isConsumerEmailDomain(domain)) continue;
    if (STUDENT_SUBDOMAIN_RE.test(domain)) continue;
    if (isVerifiedEducatorEmail(email, extraAllowlist, options)) continue;
    domains.add(domain);
  }
  return Array.from(domains).sort();
}