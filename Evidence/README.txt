PhishScope 2.0.0
How to reproduce the URL comparison and check the browser demonstration

What the files show
-------------------
results.json contains the raw aggregate counts used in sections 8 and 9.
summary.csv converts them to percentages and retains all four counts.
test-log.txt contains excerpts from the engine, browser, monitoring, package,
arithmetic and rehearsal checks. Measured timings depend on the machine.
check-demo.mjs verifies the steps in the slide demonstration and user guide.
evaluate.py checks the original archive and streams label and URL pairs.
evaluate.mjs compiles the release source in memory, checks the frozen
classifier outputs and compares the two URL policies on the same inputs.

Reading the results
-------------------
"all" contains 37,424 rows across 29,683 held-out sites. There are 17,092
phishing URLs and 20,332 legitimate URLs. Source label 0 means phishing.
"root" includes addresses whose pathname is / and which have no query.
"pathOrQuery" contains the other 3,865 rows. None has a legitimate label.
NA denotes an undefined rate. A zero count of false alarms on that subset
cannot establish a zero false-positive rate.

For each population, read the domain model row separately. It uses a score
threshold of 0.49. The four URL rows are two paired comparisons at 30 points
(review) and 65 points (high risk). The rules, empty custom lists and local
lookup index stay fixed. Enabling the classifier can add 17 points for an
eligible public host. On 85 test rows the URL engine skips this component.
The standalone classifier is evaluated on the whole split. No held-out URL
matched the training fingerprint index. The URL evaluation obtains no mail,
page content or live registration data. These results do not measure the
end-to-end accuracy of the extension.

TP and TN count correct detections and correct passes. FP counts legitimate
addresses flagged. FN counts missed phishing addresses.
Precision = TP / (TP + FP). Recall = TP / (TP + FN).
False-positive rate = FP / (FP + TN). F1 = 2 TP / (2 TP + FP + FN).
All rates in the CSV are percentages, rounded only after division.
At 30 points the improvement is 2,803 / 17,092, or 16.40 percentage points.
Subtracting the two displayed two-decimal percentages can change the last
digit. The benchmark prevalence differs from what a campus user might see.

Repeat the URL experiment without retraining
---------------------------------------------
Use a fresh copy of the extracted submission, Node.js 20 or later and
Python 3.10 or later. Dependency installation may require internet access.
Python's standard library is sufficient for this comparison. From the repository root, run the following commands.

  npm ci
  python Evidence/evaluate.py . path/to/uci-967.zip

Replace the last argument with the path to the original UCI archive below.
Keep the ZIP intact. The script checks its SHA-256 before reading the CSV,
and writes aggregate JSON to the console. Compare it with results.json.
The script reads the entries strictly as data. Never open the URLs.
It fails if the site split, recorded model counts or policy checks disagree.

Check the application in a disposable working copy
---------------------------------------------------
After npm ci, set PHISHSCOPE_CHROME to the executable path of a local Chrome
for Testing installation if automatic discovery cannot locate one. The
browser scripts create temporary profiles. PHISHSCOPE_TEMP can point at a
writable temporary folder. The recorded runs used Windows, Node 24.14.1,
Python 3.12 and Chrome for Testing 149. From the repository root run
  npm run check
  npm test
  npm run build
  npm run test:browser
  npm run test:live
  npm run release
  npm run test:package
  node Evidence/check-demo.mjs

In Windows PowerShell, npm.cmd can replace npm. The release step repeats
the type check, unit tests and build before creating the two software ZIPs.
The package test checks both software archives. The course submission adds
the report, deck, guide, recording and evidence around the same project.
The registry test uses a local response fixture. The live guard test grants
access only to the local test host in its temporary copy.

Optional model reconstruction
-----------------------------
Only use a separate copy of PhishScope for training. Training writes to
src/models and creates intermediate feature files in the scratch directory.
Use a fresh Python 3.12 environment and install the locked project packages
with npm ci first. From that separate PhishScope folder run

  python -m pip install -r scripts/requirements-training.txt
  python scripts/train.py path/to/uci-967.zip path/to/new-scratch-folder
  node scripts/parity.mjs path/to/new-scratch-folder

The same scratch folder is needed for both commands. Parity checks the
JavaScript scorer against the Python counts, the 99 validation thresholds
and the training fingerprint index. The original split is site-disjoint.
Its train, validation and test sizes are 163,179, 34,081 and 37,424 rows.
Starting from 235,795 rows, preparation rejects 10 invalid rows and removes
1,099 redundant rows plus both rows of one conflicting pair. Reproduction
of the reported URL comparison uses the shipped model, so no refit is needed.

Data credit
-----------
Arvind Prasad and Shalini Chandra (2024). PhiUSIIL Phishing URL (Website).
UCI Machine Learning Repository, dataset 967.
https://archive.ics.uci.edu/dataset/967/phiusil-phishing-url-dataset
Licence CC BY 4.0   https://creativecommons.org/licenses/by/4.0/
SHA-256   0a639fd03aea6308c5b1c10c92aa23c2ce1505447a9137271865cd0badc9a59a

Changes include normalisation, duplicate handling, site partitioning,
feature extraction, training, a train-only fingerprint index and aggregate
comparisons. No raw corpus is distributed with this project. For software,
font and registration data credits see extension/third-party.txt.
