"""Train a host-only ensemble on UCI 967. No network, browser or site requests."""
import csv
import hashlib
import io
import json
import os
from pathlib import Path
from collections import Counter
from subprocess import Popen, PIPE
import sys
from zipfile import ZipFile

import numpy as np
from sklearn.ensemble import GradientBoostingClassifier
from sklearn.metrics import confusion_matrix

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'src' / 'models'
OUT.mkdir(exist_ok=True)
archive = Path(sys.argv[1])
if hashlib.sha256(archive.read_bytes()).hexdigest() != '0a639fd03aea6308c5b1c10c92aa23c2ce1505447a9137271865cd0badc9a59a':
    raise ValueError('Source does not match the pinned UCI 967 release')
scratch = Path(sys.argv[2]).resolve()
scratch.mkdir(parents=True, exist_ok=True)
feature_path = scratch / 'scope-extract.cjs'
rows_path = scratch / 'scope-v2-features.ndjson'
node = os.environ.get('SCOPE_NODE', 'node')
with Popen([node, '-e', """require('esbuild').buildSync({
  entryPoints:['scripts/extract.ts'], platform:'node', bundle:true, target:'node20', outfile:process.argv[1]
})""", str(feature_path)], cwd=ROOT) as build:
    if build.wait():
        raise RuntimeError('Could not compile the feature extractor')

with ZipFile(archive) as source, rows_path.open('wb') as output:
    files = [i for i in source.infolist() if i.filename.lower().endswith('.csv')]
    if len(files) != 1 or files[0].file_size > 100_000_000:
        raise ValueError('Unexpected UCI 967 archive')
    with source.open(files[0]) as stream, Popen([node, str(feature_path)], cwd=ROOT, stdin=PIPE, stdout=output) as worker:
        reader = csv.DictReader(io.TextIOWrapper(stream, 'utf-8-sig', newline=''))
        for record in reader:
            pair = json.dumps([record['label'], record['URL']])
            worker.stdin.write(pair.encode('ascii') + b'\n')
        worker.stdin.close()
        if worker.wait():
            raise RuntimeError('Feature extraction failed')

by_group, families, known = [[], [], []], [set(), set(), set()], []
# Adjacent three-character patterns. Five site-disjoint folds ensure a training
# row never contributes to its own spelling statistics. Only aggregate counts survive.
parts=np.zeros((5,2,39**3),dtype=np.int64)
train_counts=Counter()
def fold(family):
    return int(family[:8],16)%5
with rows_path.open('r', encoding='ascii') as source:
    meta = json.loads(next(source))
    if meta['input'] != 235795:
        raise ValueError('Expected 235795 records in source')
    for line in source:
        group, label, bare, family, digest, base, grams = json.loads(line)
        families[group].add(family)
        if group == 0:
            train_counts[family,label]+=1
            if train_counts[family,label]==1:
                for g in set(grams):
                    parts[fold(family),label,g]+=1
            if label:
                known.append(bytes.fromhex(digest))

assert all(families[i].isdisjoint(families[j]) for i, j in ((0, 1), (0, 2), (1, 2)))
def gram_table(counts):
    # Smooth rare patterns towards the global prior and quantize for exact parity.
    negative,positive=counts
    prior=positive.sum()/counts.sum()
    odds=(positive+24*prior)/(negative+24*(1-prior))
    return np.rint(1000*np.log(odds*(1-prior)/prior)).astype(int).tolist()

full=parts.sum(axis=0)
tables=[gram_table(full-exclude) for exclude in parts]+[gram_table(full)]
weights=[]
with rows_path.open('r',encoding='ascii') as source:
    next(source)
    for line in source:
        group,label,bare,family,digest,base,grams=json.loads(line)
        table=tables[fold(family)] if group==0 else tables[-1]
        values=[table[index] for index in grams]
        by_group[group].append([label,int(bare),*base,sum(values)/len(values),max(values),min(values)])
        if group==0:
            weights.append(1/train_counts[family,label])
train, dev, test = [np.asarray(rows, dtype=np.float64) for rows in by_group]
del by_group
print('Prepared partitions', [len(train), len(dev), len(test)], meta, flush=True)
forest = GradientBoostingClassifier(n_estimators=68, learning_rate=.11, max_depth=4,
    min_samples_leaf=80, max_features=None, random_state=42)
forest.fit(train[:, 2:], train[:, 0],sample_weight=np.array(weights))

# A single shipping configuration, selected only from validation rows.
def outcomes(labels, probabilities, t):
    tn, fp, fn, tp = confusion_matrix(labels, probabilities >= t, labels=[0, 1]).ravel()
    return dict(tp=int(tp), fp=int(fp), tn=int(tn), fn=int(fn))

def metric(row):
    return row['tp'] / max(1, row['tp'] + row['fn']), row['fp'] / max(1, row['fp'] + row['tn'])

validation = forest.predict_proba(dev[:, 2:])[:, 1]
sweep = [dict(threshold=i / 100, **outcomes(dev[:, 0], validation, i / 100)) for i in range(1, 100)]
candidates = [row for row in sweep if metric(row)[1] <= .04]
opt = max(candidates, key=lambda row: (metric(row)[0], -metric(row)[1]))
cutoff = opt['threshold']

# Export exact split thresholds. JavaScript evaluates input columns as float32 just like sklearn.
trees = []
for estimator, in forest.estimators_:
    tree = estimator.tree_
    entries = []
    for i, variable in enumerate(tree.feature):
        if variable < 0:
            entries.append([float(tree.value[i, 0, 0]) * forest.learning_rate])
        else:
            entries.append([int(variable), float(tree.threshold[i]), int(tree.children_left[i]), int(tree.children_right[i])])
    trees.append(entries)
prior = np.average(train[:, 0],weights=weights)
model = dict(threshold=cutoff, features=train.shape[1] - 2, bias=float(np.log(prior / (1 - prior))),
             baseline=np.median(train[:, 2:], axis=0).tolist(), trees=trees, grams=tables[-1])
(OUT / 'ensemble.json').write_text(json.dumps(model, separators=(',', ':')), 'utf-8')
(OUT / 'training.idx').write_bytes(b''.join(sorted(known)))
test_score = forest.predict_proba(test[:, 2:])[:, 1]
summary = dict(
    source='UCI PhiUSIIL 967', sha256=hashlib.sha256(archive.read_bytes()).hexdigest(),
    **meta, train=len(train), dev=len(dev), test=len(test),
    sites=[len(group) for group in families], known=len(known), validation=sweep, threshold=cutoff,
    holdout=outcomes(test[:, 0], test_score, cutoff),
    root=outcomes(test[test[:, 1] == 1, 0], test_score[test[:, 1] == 1], cutoff),
    path=outcomes(test[test[:, 1] == 0, 0], test_score[test[:, 1] == 0], cutoff),
)
(OUT / 'evaluation.json').write_text(json.dumps(summary, indent=2), 'utf-8')
print('Threshold:', cutoff, 'Test matrix:', summary['holdout'], 'Shape check:', summary['path'])
