import { defineSource } from '../source-definition';

import { HOST, SEARCH_PATH, parsePage } from './prometr.parser';

export const prometr = defineSource({
  id: 'prometr',
  host: HOST,
  // NOTE: pick a complex that still has units — a sold-out page has no unit table and reads as an
  // empty search, so it no longer exercises the parser (pogorany sold out by 2026-11-28).
  sample: 'https://prometr.by/newbuild_belarus/grodno/belye-rosy/',
  about: 'новостройки: квартиры в продаже по комплексу',
  searchPath: SEARCH_PATH,
  singlePage: true,
  reportsRemoved: true,
  // TODO [M]: no proxy — not measured from the Hetzner host; curl prometr.by from it after deploy.
  parse: parsePage,
});
