/**
 * Original, bounded prompts for a local trivia prototype.
 * Points are editorial difficulty ratings (20–100), not survey results or
 * measured answer popularity. Closed sets keep validation transparent.
 */
const a = (label, points, ...aliases) => ({ label, points, aliases });
const q = (id, category, prompt, hint, answers) => ({ id, category, prompt, hint, answers });

export const QUESTIONS = [
  q('world-south-america', 'World', 'Name a present-day sovereign country in South America.', 'The twelve sovereign countries count; overseas territories do not.', [
    a('Brazil', 20, 'Brasil'), a('Argentina', 30), a('Chile', 35), a('Peru', 40),
    a('Colombia', 45), a('Venezuela', 50), a('Ecuador', 55), a('Uruguay', 65),
    a('Bolivia', 70), a('Paraguay', 80), a('Guyana', 90), a('Suriname', 100, 'Surinam'),
  ]),
  q('world-germany-borders', 'World', 'Name a country that shares a land border with Germany.', 'There are nine. A sea crossing does not count.', [
    a('France', 20), a('Poland', 30), a('Austria', 40), a('Switzerland', 45),
    a('Netherlands', 55, 'Holland'), a('Belgium', 60), a('Denmark', 75),
    a('Czechia', 85, 'Czech Republic'), a('Luxembourg', 100, 'Luxemburg'),
  ]),
  q('world-france-borders', 'World', 'Name a country sharing a land border with metropolitan France.', 'Only the part of France in Europe counts; there are eight neighbours.', [
    a('Spain', 20), a('Germany', 30), a('Italy', 35), a('Belgium', 45),
    a('Switzerland', 55), a('Luxembourg', 75, 'Luxemburg'), a('Monaco', 90), a('Andorra', 100),
  ]),
  q('world-canada-land', 'World', 'Name a U.S. state with a land border with Canada.', 'Ten states count. Borders only through the Great Lakes do not.', [
    a('Alaska', 20, 'AK'), a('Washington', 30, 'WA', 'Washington State'), a('Montana', 40, 'MT'),
    a('New York', 45, 'NY', 'New York State'), a('Maine', 55, 'ME'), a('North Dakota', 65, 'ND'),
    a('Minnesota', 70, 'MN'), a('Vermont', 80, 'VT'), a('Idaho', 90, 'ID'), a('New Hampshire', 100, 'NH'),
  ]),
  q('world-eu-2004', 'World', 'Name a country that joined the European Union in 2004.', 'The enlargement on 1 May 2004 added ten countries.', [
    a('Poland', 20), a('Hungary', 35), a('Czechia', 40, 'Czech Republic'),
    a('Slovakia', 50), a('Estonia', 55), a('Latvia', 60), a('Lithuania', 65),
    a('Slovenia', 80), a('Cyprus', 90), a('Malta', 100),
  ]),
  q('world-m-states', 'World', 'Name a U.S. state whose name starts with M.', 'Use its full English name or its two-letter postal abbreviation.', [
    a('Michigan', 20, 'MI'), a('Massachusetts', 30, 'MA'), a('Minnesota', 40, 'MN'),
    a('Mississippi', 50, 'MS'), a('Missouri', 60, 'MO'), a('Montana', 75, 'MT'),
    a('Maryland', 85, 'MD'), a('Maine', 100, 'ME'),
  ]),
  q('world-n-states', 'World', 'Name a U.S. state whose name starts with N.', 'Use its full English name or its two-letter postal abbreviation.', [
    a('New York', 20, 'NY', 'New York State'), a('Nevada', 30, 'NV'),
    a('New Jersey', 40, 'NJ'), a('New Mexico', 50, 'NM'), a('North Carolina', 60, 'NC'),
    a('Nebraska', 75, 'NE'), a('North Dakota', 85, 'ND'), a('New Hampshire', 100, 'NH'),
  ]),
  q('world-caribbean-islands', 'World', 'Name a sovereign Caribbean island nation.', 'The Bahamas counts. Mainland countries and overseas territories do not.', [
    a('Cuba', 20), a('Jamaica', 25), a('Bahamas', 35, 'The Bahamas'),
    a('Barbados', 40), a('Haiti', 45), a('Dominican Republic', 50),
    a('Trinidad and Tobago', 55, 'Trinidad & Tobago'), a('Saint Lucia', 65, 'St Lucia', 'St. Lucia'),
    a('Grenada', 70), a('Antigua and Barbuda', 80, 'Antigua & Barbuda'),
    a('Dominica', 85), a('Saint Kitts and Nevis', 95, 'St Kitts and Nevis', 'St. Kitts & Nevis'),
    a('Saint Vincent and the Grenadines', 100, 'St Vincent and the Grenadines', 'St. Vincent & the Grenadines'),
  ]),

  q('nature-planets', 'Nature', 'Name one of the eight planets in our Solar System.', 'Use the planet’s English name. Dwarf planets do not count.', [
    a('Earth', 20), a('Mars', 25), a('Jupiter', 35), a('Saturn', 45),
    a('Venus', 60), a('Mercury', 75), a('Uranus', 85), a('Neptune', 100),
  ]),
  q('nature-bears', 'Nature', 'Name one of the eight living bear species.', 'Use a species name; subspecies such as the grizzly are included under brown bear.', [
    a('Polar bear', 20, 'Polar'), a('Giant panda', 30, 'Panda', 'Panda bear'),
    a('Brown bear', 40, 'Brown', 'Grizzly', 'Grizzly bear', 'Kodiak bear'),
    a('American black bear', 50, 'North American black bear'),
    a('Asiatic black bear', 65, 'Asian black bear', 'Moon bear', 'Himalayan black bear'),
    a('Sloth bear', 80), a('Sun bear', 90, 'Malayan sun bear'),
    a('Spectacled bear', 100, 'Andean bear'),
  ]),
  q('nature-clouds', 'Nature', 'Name one of the ten principal cloud genera.', 'Single cloud types, such as cumulus, count. Names of species within a genus do not.', [
    a('Cumulus', 20), a('Cirrus', 25), a('Stratus', 35), a('Cumulonimbus', 45),
    a('Altocumulus', 55), a('Cirrostratus', 65), a('Stratocumulus', 75),
    a('Altostratus', 80), a('Nimbostratus', 90), a('Cirrocumulus', 100),
  ]),
  q('nature-single-symbol', 'Nature', 'Name a chemical element with a one-letter symbol.', 'The element’s full English name or its one-letter symbol counts.', [
    a('Hydrogen', 20, 'H'), a('Oxygen', 25, 'O'), a('Carbon', 30, 'C'),
    a('Nitrogen', 35, 'N'), a('Sulfur', 40, 'S', 'Sulphur'), a('Phosphorus', 45, 'P'),
    a('Potassium', 55, 'K'), a('Fluorine', 60, 'F'), a('Iodine', 65, 'I'),
    a('Boron', 75, 'B'), a('Uranium', 80, 'U'), a('Vanadium', 85, 'V'),
    a('Tungsten', 95, 'W', 'Wolfram'), a('Yttrium', 100, 'Y'),
  ]),
  q('nature-first-elements', 'Nature', 'Name an element with an atomic number from 1 to 20.', 'Give its English name or chemical symbol, rather than its atomic number.', [
    a('Hydrogen', 20, 'H'), a('Helium', 25, 'He'), a('Lithium', 40, 'Li'),
    a('Beryllium', 90, 'Be'), a('Boron', 75, 'B'), a('Carbon', 25, 'C'),
    a('Nitrogen', 35, 'N'), a('Oxygen', 20, 'O'), a('Fluorine', 65, 'F'),
    a('Neon', 50, 'Ne'), a('Sodium', 45, 'Na'), a('Magnesium', 55, 'Mg'),
    a('Aluminium', 60, 'Aluminum', 'Al'), a('Silicon', 70, 'Si'),
    a('Phosphorus', 80, 'P'), a('Sulfur', 50, 'Sulphur', 'S'),
    a('Chlorine', 40, 'Cl'), a('Argon', 100, 'Ar'), a('Potassium', 65, 'K'), a('Calcium', 35, 'Ca'),
  ]),
  q('nature-moon-phases', 'Nature', 'Name one of the eight main phases of the Moon.', 'Include waxing or waning when needed; “crescent” alone is too broad.', [
    a('Full moon', 20, 'Full'), a('New moon', 30, 'New'),
    a('First quarter', 45, 'First quarter moon', 'Waxing half moon'),
    a('Third quarter', 65, 'Third quarter moon', 'Last quarter', 'Last quarter moon', 'Waning half moon'),
    a('Waxing crescent', 55, 'Waxing crescent moon'), a('Waning crescent', 75, 'Waning crescent moon'),
    a('Waxing gibbous', 90, 'Waxing gibbous moon'), a('Waning gibbous', 100, 'Waning gibbous moon'),
  ]),
  q('nature-taxonomy', 'Nature', 'Name a principal biological rank from domain down to species.', 'There are eight principal ranks here; “sub-” and “super-” ranks do not count.', [
    a('Species', 20), a('Kingdom', 30), a('Genus', 40, 'Genera'), a('Family', 50),
    a('Class', 65), a('Order', 75), a('Phylum', 90, 'Phyla', 'Division'), a('Domain', 100),
  ]),
  q('nature-si-prefix', 'Nature', 'Name an SI prefix for a multiplier greater than one.', 'Use the prefix’s full name. The official list through quetta counts.', [
    a('Kilo', 20), a('Mega', 25), a('Giga', 30), a('Tera', 40), a('Hecto', 50),
    a('Deca', 55, 'Deka'), a('Peta', 65), a('Exa', 75), a('Zetta', 85),
    a('Yotta', 90), a('Ronna', 95), a('Quetta', 100),
  ]),

  q('culture-western-zodiac', 'Culture', 'Name one of the twelve Western zodiac signs.', 'Use the sign’s English name. Ophiuchus is not part of this twelve-sign system.', [
    a('Leo', 20), a('Aries', 25), a('Gemini', 30), a('Taurus', 35), a('Scorpio', 40, 'Scorpius'),
    a('Cancer', 45), a('Virgo', 50), a('Libra', 60), a('Pisces', 70),
    a('Sagittarius', 80), a('Aquarius', 90), a('Capricorn', 100, 'Capricornus'),
  ]),
  q('culture-chinese-zodiac', 'Culture', 'Name an animal in the traditional twelve-year Chinese zodiac.', 'Common English variants such as goat, sheep and ram are accepted.', [
    a('Dragon', 20), a('Tiger', 25), a('Rat', 30), a('Rabbit', 35, 'Hare'),
    a('Horse', 40), a('Snake', 45, 'Serpent'), a('Monkey', 50), a('Dog', 55),
    a('Pig', 65, 'Boar'), a('Ox', 75, 'Cow', 'Bull'), a('Rooster', 90, 'Chicken', 'Cock'),
    a('Goat', 100, 'Sheep', 'Ram'),
  ]),
  q('culture-decathlon', 'Culture', 'Name an event in the standard men’s outdoor decathlon.', 'Give a full event name, including distance for track events.', [
    a('100 metres', 20, '100 meters', '100m', '100 metre sprint', '100 meter sprint'),
    a('Long jump', 30), a('High jump', 35), a('Shot put', 45, 'Shotput'), a('Pole vault', 50),
    a('Discus throw', 60, 'Discus'), a('Javelin throw', 70, 'Javelin'),
    a('400 metres', 80, '400 meters', '400m', '400 metre race', '400 meter race'),
    a('110 metres hurdles', 90, '110 meters hurdles', '110m hurdles', '110 metre hurdles', '110 meter hurdles'),
    a('1500 metres', 100, '1500 meters', '1500m', '1500 metre race', '1500 meter race'),
  ]),
  q('culture-smash-64', 'Culture', 'Name a playable fighter in the original Nintendo 64 Super Smash Bros.', 'The eight starting fighters and four unlockable fighters all count.', [
    a('Mario', 20), a('Pikachu', 25), a('Link', 30), a('Kirby', 35),
    a('Donkey Kong', 40, 'DK'), a('Yoshi', 45), a('Luigi', 55), a('Fox', 65, 'Fox McCloud'),
    a('Samus', 75, 'Samus Aran'), a('Captain Falcon', 85, 'C Falcon', 'Capt Falcon'),
    a('Jigglypuff', 95), a('Ness', 100),
  ]),
  q('culture-folio-comedies', 'Culture', 'Name a Shakespeare play listed as a comedy in the First Folio.', 'Use a play title. The First Folio’s original classification counts, including The Tempest.', [
    a('A Midsummer Night’s Dream', 20, 'Midsummer Nights Dream', 'A Midsummer Nights Dream'),
    a('The Tempest', 25, 'Tempest'), a('Twelfth Night', 35, '12th Night', 'Twelfth Night or What You Will'),
    a('Much Ado About Nothing', 40), a('The Taming of the Shrew', 45, 'Taming of the Shrew'),
    a('The Merchant of Venice', 50, 'Merchant of Venice'), a('As You Like It', 55),
    a('The Comedy of Errors', 60, 'Comedy of Errors'), a('The Merry Wives of Windsor', 65, 'Merry Wives of Windsor'),
    a('The Winter’s Tale', 75, 'Winters Tale', 'The Winters Tale'),
    a('Love’s Labour’s Lost', 80, 'Loves Labours Lost', 'Loves Labors Lost', 'Love’s Labor’s Lost'),
    a('Measure for Measure', 85), a('All’s Well That Ends Well', 95, 'Alls Well That Ends Well'),
    a('The Two Gentlemen of Verona', 100, 'Two Gentlemen of Verona'),
  ]),
  q('culture-best-picture-2010s', 'Culture', 'Name a film released in 2010–2019 that won the Oscar for Best Picture.', 'Use the film’s original release year, rather than the year of the ceremony.', [
    a('Parasite', 20), a('The King’s Speech', 30, 'Kings Speech', 'The Kings Speech'),
    a('Argo', 40), a('12 Years a Slave', 45, 'Twelve Years a Slave'),
    a('Moonlight', 50), a('Green Book', 60), a('The Shape of Water', 70, 'Shape of Water'),
    a('Birdman', 80, 'Birdman or The Unexpected Virtue of Ignorance'),
    a('Spotlight', 90), a('The Artist', 100, 'Artist'),
  ]),

  q('everyday-calendar', 'Everyday', 'Name a month with exactly 31 days.', 'Use the Gregorian calendar. A standard three-letter abbreviation also counts.', [
    a('January', 20, 'Jan'), a('July', 30, 'Jul'), a('December', 40, 'Dec'),
    a('March', 50, 'Mar'), a('August', 65, 'Aug'), a('May', 80), a('October', 100, 'Oct'),
  ]),
  q('everyday-poker', 'Everyday', 'Name a standard five-card poker hand category.', 'Royal flush is accepted separately; wild-card-only hands do not count.', [
    a('Royal flush', 20), a('Full house', 30), a('Straight', 40), a('Flush', 45),
    a('Straight flush', 55), a('Four of a kind', 65, 'Four of a kind', 'Quads', '4 of a kind'),
    a('Three of a kind', 75, 'Trips', '3 of a kind'), a('Two pair', 80, 'Two pairs', '2 pair'),
    a('One pair', 90, 'Pair', 'A pair', '1 pair'), a('High card', 100, 'No pair'),
  ]),
  q('everyday-monopoly', 'Everyday', 'Name a property colour group on the current standard U.S. Monopoly board.', 'The eight street groups count. Railroads and utilities are not colour groups.', [
    a('Dark blue', 20, 'Navy blue', 'Navy'), a('Red', 30), a('Yellow', 40), a('Green', 50),
    a('Orange', 60), a('Light blue', 75, 'Sky blue'), a('Pink', 85, 'Magenta'), a('Brown', 100),
  ]),
  q('everyday-card-ranks', 'Everyday', 'Name a card rank in a standard 52-card deck.', 'Number words and digits both count. Jokers are not in the 52-card deck.', [
    a('Ace', 20, 'A'), a('King', 25, 'K'), a('Queen', 30, 'Q'), a('Jack', 35, 'J'),
    a('Ten', 45, '10'), a('Two', 50, '2', 'Deuce'), a('Seven', 60, '7'),
    a('Three', 65, '3'), a('Eight', 70, '8'), a('Nine', 75, '9'),
    a('Five', 85, '5'), a('Four', 95, '4'), a('Six', 100, '6'),
  ]),
  q('everyday-clue-rooms', 'Everyday', 'Name a room on the classic Clue / Cluedo mansion board.', 'The nine original rooms count. The central staircase is not a room.', [
    a('Kitchen', 20), a('Library', 30), a('Dining room', 40, 'Dining'),
    a('Lounge', 50), a('Study', 60), a('Hall', 70), a('Ballroom', 80, 'Ball room'),
    a('Billiard room', 90, 'Billiards room', 'Billiards'), a('Conservatory', 100),
  ]),
  q('everyday-polygons', 'Everyday', 'Name a polygon by its number of sides, from 3 to 12.', 'For example, “triangle” counts. Special cases such as “equilateral triangle” are too specific.', [
    a('Triangle', 20, 'Trigon'), a('Quadrilateral', 30, 'Quadrangle', 'Tetragon'),
    a('Pentagon', 40), a('Hexagon', 45), a('Octagon', 50), a('Heptagon', 65, 'Septagon'),
    a('Decagon', 75), a('Nonagon', 85, 'Enneagon'), a('Dodecagon', 95),
    a('Hendecagon', 100, 'Undecagon', 'Endecagon'),
  ]),
];

/** Case-, accent- and punctuation-insensitive matching, including leading articles. */
export function normalizeAnswer(value) {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’‘`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/^(?:the|an|a)\s+/, '')
    .replace(/\s+/g, ' ');
}

/** Unknown answers receive no points; nothing is guessed or sent to a service. */
export function evaluateAnswer(question, text) {
  const normalized = normalizeAnswer(text);
  if (!normalized || !Array.isArray(question?.answers)) {
    return { valid: false, label: String(text ?? '').trim(), points: 0 };
  }
  const answer = question.answers.find(({ label, aliases = [] }) =>
    [label, ...aliases].some(candidate => normalizeAnswer(candidate) === normalized)
  );
  return answer
    ? { valid: true, label: answer.label, points: answer.points }
    : { valid: false, label: String(text ?? '').trim(), points: 0 };
}
