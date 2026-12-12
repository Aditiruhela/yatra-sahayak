import en from './en';
import hi from './hi';
import mr from './mr';
import gu from './gu';
import bn from './bn';
import {
  SA_LOCALE,
  TE_LOCALE,
  TA_LOCALE,
  KN_LOCALE,
  ML_LOCALE,
  PA_LOCALE,
  OR_LOCALE,
  AS_LOCALE,
  MA_LOCALE,
  UR_LOCALE,
  NE_LOCALE,
  KOK_LOCALE,
  KS_LOCALE,
  SD_LOCALE,
  DOI_LOCALE,
  MNI_LOCALE,
  SAT_LOCALE,
  BRX_LOCALE
} from './indianLanguages';
import { DEFAULT_LANGUAGE } from '../constants/appConfig';

function isObject(item) {
  return Boolean(item && typeof item === 'object' && !Array.isArray(item));
}

export function deepMerge(target, source) {
  if (!source) return target || {};
  if (!target) return source || {};
  const output = { ...target };
  for (const key of Object.keys(source)) {
    if (isObject(source[key]) && isObject(target[key])) {
      output[key] = deepMerge(target[key], source[key]);
    } else if (source[key] !== undefined) {
      output[key] = source[key];
    }
  }
  return output;
}

export const RAW_LOCALE_MAP = {
  en,
  hi,
  sa: SA_LOCALE,
  bn,
  te: TE_LOCALE,
  mr,
  ta: TA_LOCALE,
  gu,
  kn: KN_LOCALE,
  ml: ML_LOCALE,
  pa: PA_LOCALE,
  or: OR_LOCALE,
  as: AS_LOCALE,
  ma: MA_LOCALE,
  ur: UR_LOCALE,
  ne: NE_LOCALE,
  kok: KOK_LOCALE,
  ks: KS_LOCALE,
  sd: SD_LOCALE,
  doi: DOI_LOCALE,
  mni: MNI_LOCALE,
  sat: SAT_LOCALE,
  brx: BRX_LOCALE
};

const BUNDLE_CACHE = {};

export function getLocaleBundle(langCode) {
  const code = langCode || DEFAULT_LANGUAGE;
  if (BUNDLE_CACHE[code]) {
    return BUNDLE_CACHE[code];
  }

  const raw = RAW_LOCALE_MAP[code] || RAW_LOCALE_MAP[DEFAULT_LANGUAGE];
  if (code === 'en') {
    BUNDLE_CACHE.en = en;
    return en;
  }

  // Pre-layer Hindi for cultural accuracy, then the specific language
  const merged = deepMerge(deepMerge(en, hi), raw);
  BUNDLE_CACHE[code] = merged;
  return merged;
}

export const LOCALE_MAP = new Proxy(RAW_LOCALE_MAP, {
  get(target, prop) {
    if (typeof prop === 'string') {
      return getLocaleBundle(prop);
    }
    return target[prop];
  }
});
