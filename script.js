// =====================================================================
// script.js  -  the code that makes the page work.
//
// What this file does, in order:
//   1. Stores the diseases and their genes (the data we start from).
//   2. For each disease, asks WikiPathways (using a SPARQL query) which
//      pathways those genes appear in.
//   3. Shows the answers in two tables.
//   4. Draws a D3.js bar chart (number of pathways per disease).
//   5. Starts all of this automatically when the page opens.
// =====================================================================


// ---------------------------------------------------------------------
// PART 1: THE DATA
// ---------------------------------------------------------------------

// The web address of the WikiPathways SPARQL endpoint.
// An "endpoint" is a web address where you can send a SPARQL query
// and get data back. "const" means this value never changes.
const ENDPOINT = "https://sparql.wikipathways.org/sparql";

// Our diseases and their genes.
// This is an "object": a list of  name: value  pairs.
//   - the name is the disease (text in quotes)
//   - the value is an array (a list written with [ ]) of genes
// Each gene is itself a small object with two parts:
//   symbol = the gene's short name (for example DMD)
//   entrez = the gene's NCBI Gene ID number, which WikiPathways uses
const diseases = {
  "Duchenne muscular dystrophy": [{ symbol: "DMD", entrez: 1756 }],
  "Becker muscular dystrophy": [{ symbol: "DMD", entrez: 1756 }],
  "Limb-girdle muscular dystrophy": [
    { symbol: "SGCA", entrez: 6442 }, { symbol: "SGCB", entrez: 6443 },
    { symbol: "SGCG", entrez: 6445 }, { symbol: "SGCD", entrez: 6444 },
    { symbol: "CAPN3", entrez: 825 }, { symbol: "DYSF", entrez: 8291 },
    { symbol: "FKRP", entrez: 79147 }, { symbol: "ANO5", entrez: 203859 },
    { symbol: "LMNA", entrez: 4000 }
  ],
  "Facioscapulohumeral muscular dystrophy": [
    { symbol: "DUX4", entrez: 100288687 }, { symbol: "SMCHD1", entrez: 23347 },
    { symbol: "DNMT3B", entrez: 1789 }
  ],
  "Myotonic dystrophy": [
    { symbol: "DMPK", entrez: 1760 }, { symbol: "CNBP", entrez: 7555 }
  ]
};
// Note: Duchenne and Becker both use only the DMD gene, so they always
// get exactly the same pathways (and the same bar in the chart).


// ---------------------------------------------------------------------
// PART 2: THE SPARQL QUERY
// ---------------------------------------------------------------------

// A function that builds the SPARQL query text for a list of genes.
// (A function is a named block of code we can run whenever we need it.)
// "genes" is the list of genes we give to the function.
//
// SPARQL is a language for asking questions to a database of linked data.
// How to read the query that is built below:
//   PREFIX ...   : shortcuts. For example "wp:" stands for the long address
//                  http://vocabularies.wikipathways.org/wp#
//                  so we can write wp:Pathway instead of the full address.
//   SELECT DISTINCT ?symbol ?pathway ?title
//                : we want these three columns back (names starting with ?
//                  are variables). DISTINCT removes duplicate rows.
//   VALUES ?entrez { ... }
//                : "?entrez can only be one of these gene IDs" (our genes).
//   VALUES ?nodeType { wp:GeneProduct wp:Protein }
//                : "the thing we look for is a gene product OR a protein".
//                  Pathway drawings use both kinds of labels.
//   ?gene a ?nodeType ;     : ?gene is one of those types of nodes, and
//         rdfs:label ?symbol ;       it has a name (label), which we call ?symbol
//         wp:bdbEntrezGene ?entrez ; its NCBI Gene ID is one of our IDs, and
//         dcterms:isPartOf ?pathway . it is part of some ?pathway.
//   ?pathway a wp:Pathway ;  : ?pathway really is a pathway,
//            dc:title ?title ;       with a title (the name we show), and
//            wp:organismName "Homo sapiens" .   it belongs to humans.
function buildQuery(genes) {
  // Turn every gene into its full web address (what WikiPathways expects)
  // and put them in a list. A "for...of" loop repeats the code inside
  // the { } once for each gene in the list.
  const idList = [];
  for (const gene of genes) {
    idList.push("<https://identifiers.org/ncbigene/" + gene.entrez + ">");
  }
  // Glue the addresses together into one piece of text, separated by spaces
  const ids = idList.join(" ");

  // Backticks ` ` let us write text over several lines, and ${ids}
  // inserts the value of the variable "ids" into the text.
  return `
    PREFIX wp:      <http://vocabularies.wikipathways.org/wp#>
    PREFIX dcterms: <http://purl.org/dc/terms/>
    PREFIX dc:      <http://purl.org/dc/elements/1.1/>
    PREFIX rdfs:    <http://www.w3.org/2000/01/rdf-schema#>
    SELECT DISTINCT ?symbol ?pathway ?title
    WHERE {
      VALUES ?entrez { ${ids} }
      VALUES ?nodeType { wp:GeneProduct wp:Protein }
      ?gene a ?nodeType ;
            rdfs:label ?symbol ;
            wp:bdbEntrezGene ?entrez ;
            dcterms:isPartOf ?pathway .
      ?pathway a wp:Pathway ;
               dc:title ?title ;
               wp:organismName "Homo sapiens" .
    }`;
}

// A function that sends a query to WikiPathways and returns the result rows.
// "async" and "await" are used because getting data from the internet takes
// time. "await" means: wait here until the answer has arrived, then continue.
async function runQuery(query) {
  // Build the full web address: endpoint + the query (made safe for use
  // inside an address by encodeURIComponent) + the format we want (json)
  const url = ENDPOINT + "?query=" + encodeURIComponent(query) + "&format=json";

  // fetch() sends the request over the internet
  const response = await fetch(url, {
    headers: { Accept: "application/sparql-results+json" }
  });

  // If the server answered with an error, stop and report it
  if (!response.ok) {
    throw new Error("Query failed: " + response.status);
  }

  // Turn the answer (text in JSON format) into a JavaScript object
  const data = await response.json();

  // The rows we want are stored in data.results.bindings.
  // Each row looks like: { symbol: {value: "DMD"}, title: {value: "..."} ... }
  return data.results.bindings;
}


// ---------------------------------------------------------------------
// PART 3: SMALL HELPER FUNCTIONS
// ---------------------------------------------------------------------

// Adds an item to a list, but only if it is not in the list yet.
// This stops us from counting the same gene or pathway twice.
function addIfMissing(list, item) {
  if (list.includes(item) === false) {
    list.push(item);
  }
}

// Takes the list of gene objects and returns only their symbols as text,
// for example "SGCA, SGCB, SGCG"
function getSymbols(genes) {
  const symbols = [];
  for (const gene of genes) {
    symbols.push(gene.symbol);
  }
  return symbols.join(", ");
}


// ---------------------------------------------------------------------
// PART 4: THE MAIN FUNCTION (runs the whole page)
// ---------------------------------------------------------------------

async function main() {
  // Find the empty <p id="status"> in index.html and show a message in it
  const status = document.getElementById("status");
  status.textContent = "Loading...";

  // "try" runs the code inside. If anything goes wrong (for example no
  // internet), JavaScript jumps to "catch" at the bottom instead of
  // crashing, so we can show an error message.
  try {
    // These three things collect our results while we loop over the diseases:
    const diseaseSummary = [];   // one entry per disease (used by table 1 and the chart)
    const pathwayDiseases = {};  // pathway title -> list of diseases it appears in
    const pathwayGenes = {};     // pathway title -> list of genes found in it

    // Go through the diseases one at a time.
    // "for...in" gives us the name of each disease in turn.
    for (const diseaseName in diseases) {
      const genes = diseases[diseaseName];           // this disease's genes
      const rows = await runQuery(buildQuery(genes)); // ask WikiPathways

      const genesFound = [];     // gene symbols that WikiPathways knows
      const pathwaysFound = [];  // pathway titles these genes appear in

      // Every row of the answer is one gene in one pathway
      for (const row of rows) {
        const symbol = row.symbol.value;  // for example "DMD"
        const title = row.title.value;    // the pathway's name

        addIfMissing(genesFound, symbol);
        addIfMissing(pathwaysFound, title);

        // The first time we see a pathway, make empty lists for it
        if (pathwayDiseases[title] === undefined) {
          pathwayDiseases[title] = [];
          pathwayGenes[title] = [];
        }
        // Remember that this disease and this gene belong to the pathway
        addIfMissing(pathwayDiseases[title], diseaseName);
        addIfMissing(pathwayGenes[title], symbol);
      }

      // Save a summary of this disease for the table and the chart
      diseaseSummary.push({
        disease: diseaseName,
        genesInput: getSymbols(genes),
        genesFound: genesFound.join(", "),
        count: pathwaysFound.length
      });
    }

    // Everything is collected, so now show it on the page
    showGeneTable(diseaseSummary);
    showSharedTable(pathwayDiseases, pathwayGenes);
    drawBarChart(diseaseSummary);

    status.textContent = "Done.";
  } catch (error) {
    // Something went wrong: show the error on the page and in the console
    status.textContent = "Error: " + error.message;
    console.error(error);
  }
}


// ---------------------------------------------------------------------
// PART 5: THE TABLES
// ---------------------------------------------------------------------

// Builds table 1 (one row per disease) and puts it in <div id="geneTable">
function showGeneTable(diseaseSummary) {
  // Start with the header row, written as HTML text
  let html = "<table><tr><th>Disease</th><th>Genes (input)</th>" +
             "<th>Genes found in WikiPathways</th><th>Number of pathways</th></tr>";

  // Add one table row (<tr>) with four cells (<td>) for every disease
  for (const item of diseaseSummary) {
    let found = item.genesFound;
    if (found === "") {
      found = "none found";
    }
    html = html + "<tr><td>" + item.disease + "</td>" +
                  "<td>" + item.genesInput + "</td>" +
                  "<td>" + found + "</td>" +
                  "<td>" + item.count + "</td></tr>";
  }
  html = html + "</table>";

  // Put the finished HTML into the empty <div> on the page
  document.getElementById("geneTable").innerHTML = html;
}

// Builds table 2 (pathways that belong to 2 or more diseases)
function showSharedTable(pathwayDiseases, pathwayGenes) {
  let html = "<table><tr><th>Pathway</th><th>Diseases</th>" +
             "<th>Genes involved</th></tr>";
  let sharedCount = 0;

  // "title" is each pathway name in turn
  for (const title in pathwayDiseases) {
    const diseaseList = pathwayDiseases[title];

    // A pathway is "shared" if more than one disease uses it
    if (diseaseList.length >= 2) {
      sharedCount = sharedCount + 1;
      html = html + "<tr><td>" + title + "</td>" +
                    "<td>" + diseaseList.join("; ") + "</td>" +
                    "<td>" + pathwayGenes[title].join(", ") + "</td></tr>";
    }
  }
  html = html + "</table>";

  // If nothing was shared, show a sentence instead of an empty table
  if (sharedCount === 0) {
    html = "<p>No shared pathways were found.</p>";
  }
  document.getElementById("sharedTable").innerHTML = html;
}


// ---------------------------------------------------------------------
// PART 6: THE D3.js BAR CHART
// ---------------------------------------------------------------------

// Draws a horizontal bar chart. "data" is a list like:
//   [ { disease: "Duchenne muscular dystrophy", count: 12 }, ... ]
// D3 turns each item of that list into one bar.
function drawBarChart(data) {
  // The chart size in pixels. The margins are empty space around the bars,
  // where the axis labels go (the left one is big for the long disease names).
  const margin = { top: 20, right: 30, bottom: 50, left: 280 };
  const width = 900 - margin.left - margin.right;    // width of the bar area
  const height = 300 - margin.top - margin.bottom;   // height of the bar area

  // Create the drawing area:
  //   d3.select("#barChart")  finds <div id="barChart"> on the page
  //   .append("svg")          adds an <svg> element (a picture area) in it
  //   .attr("width", ...)     sets its size
  //   .append("g")            adds a group, which we move (translate) right
  //                           and down so the margins stay free for labels
  const svg = d3.select("#barChart")
    .append("svg")
    .attr("width", width + margin.left + margin.right)
    .attr("height", height + margin.top + margin.bottom)
    .append("g")
    .attr("transform", "translate(" + margin.left + "," + margin.top + ")");

  // SCALES turn data values into pixel positions.
  // x: a number (0 up to the biggest pathway count) -> a position from 0 to "width"
  // (d => d.count means "for each item d, use its count")
  const x = d3.scaleLinear()
    .domain([0, d3.max(data, d => d.count)])
    .range([0, width]);

  // y: each disease name -> its own row of height from 0 to "height".
  // scaleBand cuts the height into equal rows; padding leaves gaps between them.
  const y = d3.scaleBand()
    .domain(data.map(d => d.disease))
    .range([0, height])
    .padding(0.2);

  // AXES: draw the disease names on the left and the numbers at the bottom
  svg.append("g").call(d3.axisLeft(y));
  svg.append("g")
    .attr("transform", "translate(0," + height + ")")   // move to the bottom
    .call(d3.axisBottom(x).ticks(5));

  // THE BARS. This is the core idea of D3, a "data join":
  //   .selectAll("rect")  look for existing rectangles (there are none yet)
  //   .data(data)         link our list of data to them
  //   .join("rect")       create one rectangle for every item in the list
  // After that, each .attr(...) is run once per bar, with d = that bar's data.
  svg.selectAll("rect")
    .data(data)
    .join("rect")
    .attr("x", 0)                          // bars start at the left edge
    .attr("y", d => y(d.disease))          // vertical position from the y scale
    .attr("width", d => x(d.count))        // bar length from the x scale
    .attr("height", y.bandwidth())         // thickness of each bar
    .attr("fill", "steelblue");            // bar colour

  // The text label under the x axis
  svg.append("text")
    .attr("x", width / 2)
    .attr("y", height + 40)
    .attr("text-anchor", "middle")
    .text("Number of WikiPathways pathways");
}


// ---------------------------------------------------------------------
// PART 7: START
// ---------------------------------------------------------------------

// Run the main function as soon as the page has loaded.
// (This replaces the old "Load data" button.)
main();