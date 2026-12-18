// Only the worker writes. The migration marker and legacy rows commit together,
// so a browser restart between commit and storage cleanup cannot reimport history.
let connection;
async function database() {
  if (!connection) connection = open().catch(error=>{connection=undefined; throw error;});
  return connection;
}

function transact(db, stores, mode, action) {
  return new Promise((resolve,reject)=>{
    const tx = db.transaction(stores,mode);
    tx.onabort = ()=>reject(tx.error ?? Error("Tracker write interrupted."));
    let result;
    tx.oncomplete = ()=>resolve(result?.result);
    try { result = action(name=>tx.objectStore(name)); }
    catch(error) { tx.abort(); reject(error); }
  });
}

async function open() {
  const db = await new Promise((resolve,reject)=>{
    const req = indexedDB.open("job-apply-tracker",1);
    req.onupgradeneeded = ()=>{
      req.result.createObjectStore("jobs",{keyPath:"id"}).createIndex("position","position");
      req.result.createObjectStore("meta");
      req.result.createObjectStore("copies",{keyPath:"id"});
    };
    req.onsuccess = ()=>resolve(req.result);
    req.onerror = ()=>reject(req.error);
  });
  const {jobs} = await chrome.storage.local.get("jobs");
  if (jobs) {
    const migrated = await transact(db,["meta"],"readonly",store=>store("meta").get("migrated"));
    if (!migrated) {
      await transact(db,["jobs","meta"],"readwrite",store=>{
        jobs.forEach((job,position)=>store("jobs").add({id:job.id,position,job}));
        store("meta").put(true,"migrated");
      });
    }
    await chrome.storage.local.remove("jobs");
  }
  return db;
}

export async function getJobs() {
  if (!globalThis.indexedDB) return (await chrome.storage.local.get("jobs")).jobs ?? [];
  const rows = await transact(await database(),["jobs"],"readonly",store=>store("jobs").index("position").getAll());
  return rows.map(row=>row.job);
}

export async function saveJobs(jobs, previous = []) {
  if (!globalThis.indexedDB) return chrome.storage.local.set({jobs});
  const changed = [];
  jobs.forEach((job,position)=>{
    if (job !== previous[position] && JSON.stringify(job)!==JSON.stringify(previous[position])) changed.push({id:job.id,position,job});
  });
  if (!changed.length) return;
  await transact(await database(),["jobs"],"readwrite",store=>{
    for (const row of changed) store("jobs").put(row);
  });
  await chrome.storage.local.set({jobsRevision:crypto.randomUUID()});
}

export async function copies() {
  if (!globalThis.indexedDB) return (await chrome.storage.local.get("copies")).copies ?? [];
  return transact(await database(),["copies"],"readonly",store=>store("copies").getAll());
}

export async function saveCopies(rows) {
  if (!globalThis.indexedDB) return chrome.storage.local.set({copies:rows});
  await transact(await database(),["copies"],"readwrite",store=>{
    store("copies").clear();
    for (const copy of rows) store("copies").add(copy);
  });
  await chrome.storage.local.set({copiesRevision:crypto.randomUUID()});
}

// Frequent attempt events update one record. The worker serializes these writes.
export async function editJob(id, transform) {
  if (!globalThis.indexedDB) return editLegacyJob(id,transform);
  const db = await database();
  const row = await transact(db,["jobs"],"readonly",store=>store("jobs").get(id));
  if (!row) throw Error("The role was not found.");
  const changes=transform(row.job);
  if (!changes) return;
  row.job={...row.job,...changes};
  await transact(db,["jobs"],"readwrite",store=>store("jobs").put(row));
  await chrome.storage.local.set({jobsRevision:crypto.randomUUID()});
}

async function editLegacyJob(id, transform) {
  const jobs = await getJobs();
  const index = jobs.findIndex(job => job.id === id);
  if (index < 0) throw new Error("The role was not found.");
  const changes = transform(jobs[index]);
  if (changes) {
    const updated = jobs.slice();
    updated[index] = {...jobs[index], ...changes};
    await saveJobs(updated,jobs);
  }
}
