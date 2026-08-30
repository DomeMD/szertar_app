const fs = require('fs');

const file = 'c:/xampp/htdocs/programterv_keszito_forraskod/szertar_anti/szert.sql';
let content = fs.readFileSync(file, 'utf8');

// Update schema in szert.sql (if it exists)
content = content.replace(
    /datum DATE,\r?\n\s*leiras VARCHAR\(100\)/,
    'datum DATE,\n        datum_ig DATE,\n        leiras VARCHAR(100)'
);

// Update columns list in INSERT
content = content.replace(
    /datum,\r?\n\s*leiras/g,
    'datum,\n        datum_ig,\n        leiras'
);

// Update values in INSERT
// Currently it's:
//         '2026-01-01',
//         'NULL'
//     );
content = content.replace(
    /'2026-01-01',\r?\n\s*'NULL'\r?\n\s*\);/g,
    "'2026-01-01',\n        NULL,\n        'NULL'\n    );"
);

// Another variation if there's any other dates
content = content.replace(
    /(\d{4}-\d{2}-\d{2})',\r?\n\s*'NULL'\r?\n\s*\);/g,
    "$1',\n        NULL,\n        'NULL'\n    );"
);

fs.writeFileSync(file, content);
console.log('szert.sql updated');
