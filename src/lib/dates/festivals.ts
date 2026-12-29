export type FestivalTradition = "hindu" | "jain" | "both";
export type FestivalFilter = "all" | "hindu" | "jain";

export interface Festival {
  date: string; // YYYY-MM-DD
  name: string;
  tradition: FestivalTradition;
  note?: string;
}

export const FESTIVAL_TRADITION_LABELS: Readonly<Record<FestivalTradition, string>> = {
  hindu: "Hindu",
  jain: "Jain",
  both: "Hindu & Jain",
};

/**
 * Read-only local festival data for 2026 and 2027 (Hindu & Jain traditions only).
 * Stored locally so it never pollutes `public.calendar_events` or `daily_scores`.
 * Regional lunar tithis may occasionally vary by one day.
 */
export const FESTIVALS: ReadonlyArray<Festival> = [
  // ================= 2026 =================
  {
    date: "2026-01-14",
    name: "Makar Sankranti",
    tradition: "both",
    note: "Harvest festival marking the sun's northward journey (Uttarayan).",
  },
  {
    date: "2026-01-23",
    name: "Vasant Panchami",
    tradition: "hindu",
    note: "Spring festival honoring Goddess Saraswati, learning, and the arts.",
  },
  {
    date: "2026-02-15",
    name: "Maha Shivaratri",
    tradition: "hindu",
    note: "Night of prayer, fasting, and reflection dedicated to Lord Shiva.",
  },
  {
    date: "2026-03-03",
    name: "Holika Dahan",
    tradition: "hindu",
    note: "Evening bonfire symbolizing the triumph of good over evil.",
  },
  {
    date: "2026-03-04",
    name: "Holi",
    tradition: "hindu",
    note: "Festival of colors celebrating spring, joy, and renewal.",
  },
  {
    date: "2026-03-26",
    name: "Ram Navami",
    tradition: "hindu",
    note: "Birth celebration of Lord Rama on the ninth day of Chaitra Navratri.",
  },
  {
    date: "2026-03-31",
    name: "Mahavir Jayanti",
    tradition: "jain",
    note: "Birth anniversary (Janma Kalyanak) of Lord Mahavira, the 24th Tirthankara.",
  },
  {
    date: "2026-04-02",
    name: "Hanuman Jayanti",
    tradition: "hindu",
    note: "Celebrates the birth of Lord Hanuman, symbol of devotion and strength.",
  },
  {
    date: "2026-04-19",
    name: "Akshaya Tritiya",
    tradition: "both",
    note: "Auspicious day of abundance; Varshi Tap Parana in Jain tradition.",
  },
  {
    date: "2026-07-29",
    name: "Guru Purnima",
    tradition: "hindu",
    note: "Full-moon day honoring spiritual and academic teachers.",
  },
  {
    date: "2026-08-28",
    name: "Raksha Bandhan",
    tradition: "both",
    note: "Celebrates the bond of care and protection between siblings.",
  },
  {
    date: "2026-09-04",
    name: "Krishna Janmashtami",
    tradition: "hindu",
    note: "Marks the birth of Lord Krishna with devotion and fasting.",
  },
  {
    date: "2026-09-08",
    name: "Paryushan Begins",
    tradition: "jain",
    note: "Start of the 8-day Shwetambar Jain observance of introspection and fasting.",
  },
  {
    date: "2026-09-14",
    name: "Ganesh Chaturthi",
    tradition: "hindu",
    note: "Welcomes Lord Ganesha, remover of obstacles and patron of wisdom.",
  },
  {
    date: "2026-09-15",
    name: "Samvatsari",
    tradition: "jain",
    note: "Day of forgiveness (Micchami Dukkadam) concluding Shwetambar Paryushan.",
  },
  {
    date: "2026-09-16",
    name: "Das Lakshan Begins",
    tradition: "jain",
    note: "Start of the 10-day Digambar Jain observance of ten supreme virtues.",
  },
  {
    date: "2026-09-26",
    name: "Kshamavani",
    tradition: "jain",
    note: "Digambar Jain Day of Forgiveness seeking harmony with all beings.",
  },
  {
    date: "2026-10-11",
    name: "Sharad Navratri Begins",
    tradition: "hindu",
    note: "Nine auspicious nights honoring Goddess Durga in her nine forms.",
  },
  {
    date: "2026-10-20",
    name: "Dussehra (Vijayadashami)",
    tradition: "hindu",
    note: "Marks Lord Rama's victory over Ravana and Goddess Durga's triumph.",
  },
  {
    date: "2026-10-29",
    name: "Karwa Chauth",
    tradition: "hindu",
    note: "Traditional fast observed from sunrise until moonrise for well-being.",
  },
  {
    date: "2026-11-06",
    name: "Dhanteras",
    tradition: "hindu",
    note: "Opens the five-day Diwali festival honoring prosperity and health.",
  },
  {
    date: "2026-11-08",
    name: "Diwali / Mahavir Nirvan Diwas",
    tradition: "both",
    note: "Festival of lights; commemorates Lord Mahavira's liberation in Jainism.",
  },
  {
    date: "2026-11-10",
    name: "Govardhan Puja",
    tradition: "hindu",
    note: "Day of gratitude celebrating Lord Krishna lifting Govardhan Hill.",
  },
  {
    date: "2026-11-11",
    name: "Bhai Dooj",
    tradition: "hindu",
    note: "Final day of Diwali celebrating the bond between brothers and sisters.",
  },
  {
    date: "2026-11-14",
    name: "Gyan Panchami",
    tradition: "jain",
    note: "Day dedicated to right knowledge and venerating sacred Jain scriptures.",
  },

  // ================= 2027 =================
  {
    date: "2027-01-15",
    name: "Makar Sankranti",
    tradition: "both",
    note: "Harvest festival marking the sun's northward journey (Uttarayan).",
  },
  {
    date: "2027-02-11",
    name: "Vasant Panchami",
    tradition: "hindu",
    note: "Spring festival honoring Goddess Saraswati, learning, and the arts.",
  },
  {
    date: "2027-03-06",
    name: "Maha Shivaratri",
    tradition: "hindu",
    note: "Night of prayer, fasting, and reflection dedicated to Lord Shiva.",
  },
  {
    date: "2027-03-21",
    name: "Holika Dahan",
    tradition: "hindu",
    note: "Evening bonfire symbolizing the triumph of good over evil.",
  },
  {
    date: "2027-03-22",
    name: "Holi",
    tradition: "hindu",
    note: "Festival of colors celebrating spring, joy, and renewal.",
  },
  {
    date: "2027-04-15",
    name: "Ram Navami",
    tradition: "hindu",
    note: "Birth celebration of Lord Rama on the ninth day of Chaitra Navratri.",
  },
  {
    date: "2027-04-19",
    name: "Mahavir Jayanti",
    tradition: "jain",
    note: "Birth anniversary (Janma Kalyanak) of Lord Mahavira, the 24th Tirthankara.",
  },
  {
    date: "2027-04-20",
    name: "Hanuman Jayanti",
    tradition: "hindu",
    note: "Celebrates the birth of Lord Hanuman, symbol of devotion and strength.",
  },
  {
    date: "2027-05-09",
    name: "Akshaya Tritiya",
    tradition: "both",
    note: "Auspicious day of abundance; Varshi Tap Parana in Jain tradition.",
  },
  {
    date: "2027-07-18",
    name: "Guru Purnima",
    tradition: "hindu",
    note: "Full-moon day honoring spiritual and academic teachers.",
  },
  {
    date: "2027-08-17",
    name: "Raksha Bandhan",
    tradition: "both",
    note: "Celebrates the bond of care and protection between siblings.",
  },
  {
    date: "2027-08-25",
    name: "Krishna Janmashtami",
    tradition: "hindu",
    note: "Marks the birth of Lord Krishna with devotion and fasting.",
  },
  {
    date: "2027-08-28",
    name: "Paryushan Begins",
    tradition: "jain",
    note: "Start of the 8-day Shwetambar Jain observance of introspection and fasting.",
  },
  {
    date: "2027-09-04",
    name: "Ganesh Chaturthi",
    tradition: "hindu",
    note: "Welcomes Lord Ganesha, remover of obstacles and patron of wisdom.",
  },
  {
    date: "2027-09-04",
    name: "Samvatsari",
    tradition: "jain",
    note: "Day of forgiveness (Micchami Dukkadam) concluding Shwetambar Paryushan.",
  },
  {
    date: "2027-09-05",
    name: "Das Lakshan Begins",
    tradition: "jain",
    note: "Start of the 10-day Digambar Jain observance of ten supreme virtues.",
  },
  {
    date: "2027-09-15",
    name: "Kshamavani",
    tradition: "jain",
    note: "Digambar Jain Day of Forgiveness seeking harmony with all beings.",
  },
  {
    date: "2027-09-30",
    name: "Sharad Navratri Begins",
    tradition: "hindu",
    note: "Nine auspicious nights honoring Goddess Durga in her nine forms.",
  },
  {
    date: "2027-10-09",
    name: "Dussehra (Vijayadashami)",
    tradition: "hindu",
    note: "Marks Lord Rama's victory over Ravana and Goddess Durga's triumph.",
  },
  {
    date: "2027-10-18",
    name: "Karwa Chauth",
    tradition: "hindu",
    note: "Traditional fast observed from sunrise until moonrise for well-being.",
  },
  {
    date: "2027-10-27",
    name: "Dhanteras",
    tradition: "hindu",
    note: "Opens the five-day Diwali festival honoring prosperity and health.",
  },
  {
    date: "2027-10-29",
    name: "Diwali / Mahavir Nirvan Diwas",
    tradition: "both",
    note: "Festival of lights; commemorates Lord Mahavira's liberation in Jainism.",
  },
  {
    date: "2027-10-30",
    name: "Govardhan Puja",
    tradition: "hindu",
    note: "Day of gratitude celebrating Lord Krishna lifting Govardhan Hill.",
  },
  {
    date: "2027-10-31",
    name: "Bhai Dooj",
    tradition: "hindu",
    note: "Final day of Diwali celebrating the bond between brothers and sisters.",
  },
  {
    date: "2027-11-03",
    name: "Gyan Panchami",
    tradition: "jain",
    note: "Day dedicated to right knowledge and venerating sacred Jain scriptures.",
  },
];

export function matchesFestivalFilter(
  tradition: FestivalTradition,
  filter: FestivalFilter,
): boolean {
  if (filter === "all") return true;
  if (tradition === "both") return true;
  return tradition === filter;
}

export function getFestivalsForDate(
  dateStr: string,
  filter: FestivalFilter = "all",
): Festival[] {
  return FESTIVALS.filter(
    (f) => f.date === dateStr && matchesFestivalFilter(f.tradition, filter),
  );
}

export function getFestivalsForMonth(
  year: number,
  month: number,
  filter: FestivalFilter = "all",
): Festival[] {
  const prefix = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-`;
  return FESTIVALS.filter(
    (f) => f.date.startsWith(prefix) && matchesFestivalFilter(f.tradition, filter),
  );
}
