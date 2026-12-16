export async function comparePartitions(client) {
  // A transaction-local copy. Never alter the live log or its integrity chain.
  const plan = async sql => (await client.query('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' + sql)).rows[0]['QUERY PLAN'][0];
  const count = Number((await client.query('SELECT count(*) FROM chart_access')).rows[0].count);
  const step = Math.ceil(count / 4);
  await client.query('BEGIN');
  try {
    await client.query('CREATE TEMP TABLE range_log (LIKE chart_access) PARTITION BY RANGE (id)');
    for (let i = 0; i < 4; i++) {
      const lower = i ? i * step + 1 : 'MINVALUE', upper = i === 3 ? 'MAXVALUE' : (i+1) * step + 1;
      await client.query('CREATE TEMP TABLE section_' + i + ' PARTITION OF range_log FOR VALUES FROM (' + lower + ') TO (' + upper + ')');
    }
    await client.query('CREATE UNIQUE INDEX ON range_log(id)');
    await client.query('CREATE INDEX ON range_log(patient_id,id)');
    await client.query('INSERT INTO range_log SELECT * FROM chart_access');
    await client.query('ANALYZE range_log');
    const result = {};
    for (const table of ['chart_access','range_log']) {
      const history = await plan(`SELECT data FROM ${table} WHERE patient_id='SYN-0000021' ORDER BY id DESC LIMIT 50`);
      const recent = await plan(`SELECT id FROM ${table} WHERE id > ${count - 100} ORDER BY id`);
      result[table] = { historyBuffers: history.Plan['Shared Hit Blocks'] + history.Plan['Local Hit Blocks'] +
          history.Plan['Shared Read Blocks'] + history.Plan['Local Read Blocks'],
        historyPlan: history.Plan['Plans']?.[0]?.['Node Type'], recentPlan: recent.Plan['Node Type'],
        recentRows: recent.Plan['Actual Rows'] };
    }
    return result;
  } finally { await client.query('ROLLBACK'); }
}