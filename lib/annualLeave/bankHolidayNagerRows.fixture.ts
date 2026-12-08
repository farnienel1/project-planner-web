/**
 * Nager.Date-shaped rows (`/api/v3/PublicHolidays/2026/{country}`) for the bank-holiday region tests. Hand-written in
 * the shape Nager returns (not a live download): the GB rows carry the real 2026 subdivision pattern, plus edge rows
 * (a repeated date, a row without counties, a row without a name or date, a row without a country, another country).
 */

export type NagerRow = {
  date?: string
  localName?: string
  name?: string
  countryCode?: string
  global?: boolean
  counties?: string[] | null
}

export const NAGER_ROWS_2026: Readonly<Record<string, readonly NagerRow[]>> = {
  GB: [
    { date: '2026-01-01', localName: "New Year's Day", name: "New Year's Day", countryCode: 'GB', global: true, counties: null },
    { date: '2026-01-02', localName: '2 January', name: '2 January', countryCode: 'GB', global: false, counties: ['GB-SCT'] },
    { date: '2026-03-17', localName: "Saint Patrick's Day", name: "Saint Patrick's Day", countryCode: 'GB', global: false, counties: ['GB-NIR'] },
    { date: '2026-04-03', localName: 'Good Friday', name: 'Good Friday', countryCode: 'GB', global: true, counties: null },
    {
      date: '2026-04-06',
      localName: 'Easter Monday',
      name: 'Easter Monday',
      countryCode: 'GB',
      global: false,
      counties: ['GB-ENG', 'GB-WLS', 'GB-NIR'],
    },
    { date: '2026-05-04', localName: 'Early May Bank Holiday', name: 'Early May Bank Holiday', countryCode: 'GB', global: true, counties: null },
    { date: '2026-05-25', localName: 'Spring Bank Holiday', name: 'Spring Bank Holiday', countryCode: 'GB', global: true, counties: null },
    { date: '2026-07-13', localName: 'Battle of the Boyne', name: 'Battle of the Boyne', countryCode: 'GB', global: false, counties: ['GB-NIR'] },
    { date: '2026-08-03', localName: 'Summer Bank Holiday', name: 'Summer Bank Holiday', countryCode: 'GB', global: false, counties: ['GB-SCT'] },
    {
      date: '2026-08-31',
      localName: 'Summer Bank Holiday',
      name: 'Summer Bank Holiday',
      countryCode: 'GB',
      global: false,
      counties: ['GB-ENG', 'GB-WLS', 'GB-NIR'],
    },
    { date: '2026-11-30', localName: "Saint Andrew's Day", name: "Saint Andrew's Day", countryCode: 'GB', global: false, counties: ['GB-SCT'] },
    { date: '2026-12-25', localName: 'Christmas Day', name: 'Christmas Day', countryCode: 'GB', global: true, counties: null },
    // A second row on the same date: the first name is kept, the day once.
    { date: '2026-12-25', localName: 'Christmas (again)', name: 'Christmas (again)', countryCode: 'GB', global: true, counties: null },
    { date: '2026-12-28', localName: 'Boxing Day', name: 'Boxing Day', countryCode: 'GB', global: true, counties: null },
    // Not global and no counties: every region of the country takes it.
    { date: '2026-06-15', localName: 'Test day without counties', countryCode: 'GB', global: false, counties: [] },
    // No country on the row: read as the country asked for.
    { date: '2026-10-05', localName: 'Test day without country', global: false, counties: ['GB-SCT'] },
    // Dropped: no name, no date, another country.
    { date: '2026-09-07', countryCode: 'GB', global: true, counties: null },
    { localName: 'No date', countryCode: 'GB', global: true, counties: null },
    { date: '2026-02-02', localName: 'Lá Fhéile Bríde', name: "Saint Brigid's Day", countryCode: 'IE', global: true, counties: null },
  ],
  IE: [
    { date: '2026-01-01', localName: 'Lá Caille', name: "New Year's Day", countryCode: 'IE', global: true, counties: null },
    { date: '2026-02-02', localName: 'Lá Fhéile Bríde', name: "Saint Brigid's Day", countryCode: 'IE', global: true, counties: null },
    { date: '2026-03-17', localName: 'Lá Fhéile Pádraig', name: "Saint Patrick's Day", countryCode: 'IE', global: true, counties: null },
    { date: '2026-04-06', localName: 'Luan Cásca', name: 'Easter Monday', countryCode: 'IE', global: true, counties: null },
    { date: '2026-12-25', localName: 'Lá Nollag', name: 'Christmas Day', countryCode: 'IE', global: true, counties: null },
    { date: '2026-12-26', localName: 'Lá Fhéile Stiofáin', name: "Saint Stephen's Day", countryCode: 'IE', global: true, counties: null },
  ],
  US: [
    { date: '2026-01-01', localName: "New Year's Day", name: "New Year's Day", countryCode: 'US', global: true, counties: null },
    { date: '2026-02-16', localName: "Washington's Birthday", name: "Presidents' Day", countryCode: 'US', global: true, counties: null },
    // A state holiday: dropped for the country-wide region.
    { date: '2026-04-20', localName: "Patriots' Day", name: "Patriots' Day", countryCode: 'US', global: false, counties: ['US-MA', 'US-ME'] },
    { date: '2026-07-03', localName: 'Independence Day', name: 'Independence Day', countryCode: 'US', global: true, counties: null },
  ],
}

/** England & Wales in `NAGER_ROWS_2026`. */
const ENGLAND_AND_WALES_2026: readonly string[] = ['2026-01-01', '2026-04-03', '2026-04-06', '2026-05-04', '2026-05-25', '2026-06-15', '2026-08-31', '2026-12-25', '2026-12-28']

/** Every nation of the UK in `NAGER_ROWS_2026`: every GB row with a date and a name, one per day. */
const ALL_UK_NATIONS_2026: readonly string[] = [
  '2026-01-01',
  '2026-01-02',
  '2026-03-17',
  '2026-04-03',
  '2026-04-06',
  '2026-05-04',
  '2026-05-25',
  '2026-06-15',
  '2026-07-13',
  '2026-08-03',
  '2026-08-31',
  '2026-10-05',
  '2026-11-30',
  '2026-12-25',
  '2026-12-28',
]

/**
 * Web's answer before rulebook 1.121.5 for the stored values the owner's decision of 8 Dec changed: a bare GB / UK read
 * as England & Wales. Kept so the tests show the old expectation beside the new one.
 */
export const BANK_HOLIDAY_DAY_KEYS_2026_BEFORE_1_121_5: Readonly<Record<string, readonly string[]>> = {
  GB: ENGLAND_AND_WALES_2026,
  UK: ENGLAND_AND_WALES_2026,
}

/**
 * The answer per stored region value, from `loadBankHolidays` over `NAGER_ROWS_2026`: web's pre-1.121.0 answer
 * (recorded before the rule moved), except a bare GB / UK, which is every nation from 1.121.5 (owner decision 8 Dec,
 * "United Kingdom (all nations)" as the region list says; was England & Wales, `BANK_HOLIDAY_DAY_KEYS_2026_BEFORE_1_121_5`).
 */
export const BANK_HOLIDAY_DAY_KEYS_2026: Readonly<Record<string, readonly string[]>> = {
  // England, Wales and the stored ids that mean them.
  'GB-ENG-WLS': ENGLAND_AND_WALES_2026,
  'GB-ENG': ENGLAND_AND_WALES_2026,
  'GB-WLS': ENGLAND_AND_WALES_2026,
  // 1.121.5: a bare GB / UK is every nation (was England & Wales).
  GB: ALL_UK_NATIONS_2026,
  UK: ALL_UK_NATIONS_2026,
  'GB-SCT': [
    '2026-01-01',
    '2026-01-02',
    '2026-04-03',
    '2026-05-04',
    '2026-05-25',
    '2026-06-15',
    '2026-08-03',
    '2026-10-05',
    '2026-11-30',
    '2026-12-25',
    '2026-12-28',
  ],
  'GB-NIR': [
    '2026-01-01',
    '2026-03-17',
    '2026-04-03',
    '2026-04-06',
    '2026-05-04',
    '2026-05-25',
    '2026-06-15',
    '2026-07-13',
    '2026-08-31',
    '2026-12-25',
    '2026-12-28',
  ],
  IE: ['2026-01-01', '2026-02-02', '2026-03-17', '2026-04-06', '2026-12-25', '2026-12-26'],
  // A state holiday (not global, with counties) is dropped for a country-wide region.
  US: ['2026-01-01', '2026-02-16', '2026-07-03'],
}
