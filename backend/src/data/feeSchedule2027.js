const grades = [
  "Beginner / Debut", "Grade 1", "Grade 2", "Grade 3", "Grade 4",
  "Grade 5", "Grade 6", "Grade 7", "Grade 8",
];

const makeRows = (monthly, quarterly, halfYearly, annual) =>
  grades.map((grade, i) => ({
    grade,
    monthly: monthly[i],
    quarterly: quarterly[i],
    halfYearly: halfYearly[i],
    annual: annual[i],
  }));

const schedule = (individual, group) => ({
  INR: { Individual: individual, Group: group },
});

const usdSchedule = (individual, group) => ({
  USD: { Individual: individual, Group: group },
});

// Amounts below are final payable amounts transcribed from the supplied
// 2027 PDFs. Do not apply another discount to quarterly/half-yearly/annual.
const westernINRGroup = makeRows(
  [2100,2400,2700,3000,3500,4000,5000,5500,6000],
  [5985,6840,7695,8550,9975,11400,14250,15675,17100],
  [11340,12960,14580,16200,18900,21600,27000,29700,32400],
  [21420,24480,27540,30600,35700,40800,51000,56100,61200]
);
const westernINRIndividual = makeRows(
  [3000,3200,3500,4000,4500,5000,5800,6400,7200],
  [8550,9120,9975,11400,12825,14250,16530,18240,20520],
  [16200,17280,18900,21600,24300,27000,31320,34560,38880],
  [30600,32640,35700,40800,45900,51000,59160,65280,73440]
);

const westernUSDGroup = makeRows(
  [65,65,70,75,80,85,90,95,100],
  [185,185,200,215,230,240,255,270,285],
  [350,350,380,405,430,460,485,515,540],
  [665,665,715,765,815,865,920,970,1020]
);
const westernUSDIndividual = makeRows(
  [110,110,115,120,125,130,135,140,145],
  [315,315,330,340,355,370,385,400,415],
  [595,595,620,650,675,700,730,755,785],
  [1120,1120,1175,1225,1275,1325,1375,1430,1480]
);

const eloquenceUSDGroup = makeRows(
  [45,45,50,55,60,65,70,75,80],
  [130,130,140,155,170,185,200,215,230],
  [245,245,270,295,325,350,380,405,430],
  [460,460,510,560,610,665,715,765,815]
);
const eloquenceUSDIndividual = makeRows(
  [80,80,85,90,95,100,105,110,115],
  [230,230,240,255,270,285,300,315,330],
  [430,430,460,485,515,540,565,595,620],
  [815,815,865,920,970,1020,1070,1120,1175]
);

// Eloquence India PDF contains one fee column set, not separate Group and
// Individual rates. Per the user's confirmed decision, use those same amounts
// for both class types.
const eloquenceINR = makeRows(
  [2500,2750,3000,3250,3500,3750,4000,4250,4500],
  [7100,7810,8520,9230,9940,10650,11360,12070,12780],
  [13500,14850,16200,17550,18900,20250,21600,22950,24300],
  [25000,27500,30000,32500,35000,37500,40000,42500,45000]
);

const rowsToClassPlans = (rows) => Object.fromEntries(
  rows.map((row) => [row.grade, {
    monthly: row.monthly,
    quarterly: row.quarterly,
    halfYearly: row.halfYearly,
    annual: row.annual,
  }])
);

export const FEE_SCHEDULE_2027 = {
  "Western Music": {
    INR: {
      Individual: rowsToClassPlans(westernINRIndividual),
      Group: rowsToClassPlans(westernINRGroup),
    },
    USD: {
      Individual: rowsToClassPlans(westernUSDIndividual),
      Group: rowsToClassPlans(westernUSDGroup),
    },
  },
  "Eloquence": {
    INR: {
      Individual: rowsToClassPlans(eloquenceINR),
      Group: rowsToClassPlans(eloquenceINR),
    },
    USD: {
      Individual: rowsToClassPlans(eloquenceUSDIndividual),
      Group: rowsToClassPlans(eloquenceUSDGroup),
    },
  },
};

export const FEE_GRADES_2027 = grades;
