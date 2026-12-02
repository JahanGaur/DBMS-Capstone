const mysql = require('mysql2/promise');
const crypto = require('crypto');

let pool;
function db() {
  if (!pool) pool = mysql.createPool({
    host: process.env.DB_HOST, port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER, password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME || 'digital_library', waitForConnections: true,
    connectionLimit: 5, queueLimit: 0, ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: true } : undefined,
    timezone: 'Z', dateStrings: true
  });
  return pool;
}
const run = async (sql, params = []) => (await db().execute(sql, params))[0];
const one = async (sql, params = []) => (await run(sql, params))[0] || null;
const fail = (status, message) => Object.assign(new Error(message), { status });
const number = (value, label, min = 1) => {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min) throw fail(400, `${label} must be a valid number.`);
  return n;
};
const required = (value, label, max = 160) => {
  const s = String(value ?? '').trim();
  if (!s || s.length > max) throw fail(400, `${label} is required (maximum ${max} characters).`);
  return s;
};
const bodyOf = async req => {
  if (req.body && typeof req.body === 'object') return req.body;
  if (!req.body) return {};
  try { return JSON.parse(req.body); } catch { throw fail(400, 'Request body must be valid JSON.'); }
};
const send = (res, status, data) => res.status(status).json(data);
function demoSafe(rows) {
  return rows.map(row => {
    const safe = { ...row };
    if ('first_name' in safe) safe.first_name = 'Demo';
    if ('last_name' in safe) safe.last_name = `Reader ${safe.id}`;
    if ('member_name' in safe) safe.member_name = 'Demo reader';
    if ('member_number' in safe) safe.member_number = `DEMO-${safe.member_id || safe.id || 'READER'}`;
    if ('email' in safe) safe.email = 'hidden in demo mode';
    if ('phone' in safe) safe.phone = null;
    return safe;
  });
}
const b64 = value => Buffer.from(value).toString('base64url');
function normalizeOrigin(value) {
  try {
    const parsed = new URL(value);
    if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password) return null;
    return parsed.origin;
  } catch { return null; }
}
function issueToken(email, role = 'admin') {
  const payload=b64(JSON.stringify({sub:email,role,exp:Math.floor(Date.now()/1000)+8*60*60}));
  const unsigned=`v1.${payload}`;
  return `${unsigned}.${crypto.createHmac('sha256',process.env.AUTH_SECRET).update(unsigned).digest('base64url')}`;
}
function readToken(token) {
  if(!process.env.AUTH_SECRET||!token)return null;
  const parts=token.split('.');if(parts.length!==3||parts[0]!=='v1')return null;
  const unsigned=`${parts[0]}.${parts[1]}`;
  const expected=crypto.createHmac('sha256',process.env.AUTH_SECRET).update(unsigned).digest();
  let supplied;try{supplied=Buffer.from(parts[2],'base64url');}catch{return null;}
  if(supplied.length!==expected.length||!crypto.timingSafeEqual(supplied,expected))return null;
  try{const payload=JSON.parse(Buffer.from(parts[1],'base64url').toString());return typeof payload.sub==='string'&&payload.exp>Date.now()/1000&&payload.sub.toLowerCase()===String(process.env.ADMIN_EMAIL||'').toLowerCase()&&['admin','demo'].includes(payload.role)?payload:null;}catch{return null;}
}
const asyncRoute = fn => async (req, res) => { try { await fn(req, res); } catch (err) { console.error(err); send(res, err.status || (err.code === 'ER_DUP_ENTRY' ? 409 : 500), { error: err.status ? err.message : err.code === 'ER_DUP_ENTRY' ? 'That record already exists.' : 'The request could not be completed.' }); } };

async function dashboard(isDemo = false) {
  const [counts, active, overdue, popular, recent, activity] = await Promise.all([
    one(`SELECT (SELECT COUNT(*) FROM books WHERE is_active=1) titles,
      (SELECT COUNT(*) FROM book_copies) copies,
      (SELECT COUNT(*) FROM book_copies WHERE status='available') available,
      (SELECT COUNT(*) FROM members WHERE status='active') members,
      (SELECT COUNT(*) FROM loans WHERE status='borrowed') borrowed,
      (SELECT COUNT(*) FROM loans WHERE status='borrowed' AND due_at < CURDATE()) overdue,
      (SELECT COALESCE(SUM(amount-paid_amount),0) FROM fines WHERE status IN ('unpaid','partial')) outstanding`),
    run(`SELECT l.id, m.first_name, m.last_name, b.title, bc.accession_number, l.issued_at, l.due_at,
      GREATEST(DATEDIFF(CURDATE(),l.due_at),0) overdue_days FROM loans l
      JOIN members m ON m.id=l.member_id JOIN book_copies bc ON bc.id=l.copy_id JOIN books b ON b.id=bc.book_id
      WHERE l.status='borrowed' ORDER BY l.due_at LIMIT 6`),
    one(`SELECT COUNT(*) count FROM loans WHERE status='borrowed' AND due_at<CURDATE()`),
    run(`SELECT b.id,b.title,COUNT(l.id) borrows FROM loans l JOIN book_copies c ON c.id=l.copy_id
      JOIN books b ON b.id=c.book_id GROUP BY b.id ORDER BY borrows DESC LIMIT 5`),
    run(`SELECT l.id,m.first_name,m.last_name,b.title,l.issued_at,l.status FROM loans l
      JOIN members m ON m.id=l.member_id JOIN book_copies c ON c.id=l.copy_id JOIN books b ON b.id=c.book_id
      ORDER BY l.issued_at DESC LIMIT 6`),
    run(`SELECT DATE_FORMAT(issued_at,'%b %Y') month,COUNT(*) count FROM loans
      WHERE issued_at>=DATE_SUB(CURDATE(),INTERVAL 6 MONTH) GROUP BY YEAR(issued_at),MONTH(issued_at),DATE_FORMAT(issued_at,'%b %Y')
      ORDER BY YEAR(MIN(issued_at)),MONTH(MIN(issued_at))`)
  ]);
  return { stats: counts, activeLoans: isDemo ? demoSafe(active) : active, overdueCount: overdue.count, popularBooks: popular, recentLoans: isDemo ? demoSafe(recent) : recent, monthlyActivity: activity };
}

module.exports = asyncRoute(async (req, res) => {
  const origin = req.headers.origin;
  const requestOrigin = origin ? normalizeOrigin(origin) : null;
  const configuredOrigins = (process.env.FRONTEND_URL || '').split(',').map(value => normalizeOrigin(value.trim())).filter(Boolean);
  const localDevOrigin = requestOrigin && process.env.NODE_ENV !== 'production' &&
    /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(requestOrigin);
  const originAllowed = !origin || (requestOrigin && (configuredOrigins.includes(requestOrigin) || localDevOrigin));
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Max-Age', '600');
  if (origin && originAllowed) res.setHeader('Access-Control-Allow-Origin', requestOrigin);
  if (req.method === 'OPTIONS') {
    if (!originAllowed) return send(res, 403, { error: 'Origin not allowed by CORS configuration.' });
    return res.status(204).end();
  }
  if (!originAllowed) return send(res, 403, { error: 'Origin not allowed by CORS configuration.' });
  const path = (req.url || '/').split('?')[0].replace(/\/$/, '') || '/';
  const method = req.method;
  if(path==='/api/auth/login'&&method==='POST'){
    const d=await bodyOf(req);const expectedEmail=String(process.env.ADMIN_EMAIL||'').trim().toLowerCase();
    const email=String(d.email||'').trim().toLowerCase(),password=String(d.password||'');
    if(!expectedEmail||!process.env.ADMIN_PASSWORD||process.env.ADMIN_PASSWORD.length<12||!process.env.AUTH_SECRET||process.env.AUTH_SECRET.length<32)throw fail(503,'Set an administrator password of at least 12 characters and an AUTH_SECRET of at least 32 characters.');
    const passwordMatch=crypto.timingSafeEqual(crypto.createHash('sha256').update(password).digest(),crypto.createHash('sha256').update(process.env.ADMIN_PASSWORD).digest());
    if(email!==expectedEmail||!passwordMatch)throw fail(401,'Email or password is incorrect.');
    return send(res,200,{token:issueToken(expectedEmail),role:'admin',expires_in:28800});
  }
  if(path==='/api/auth/demo'&&method==='POST'){
    if(String(process.env.DEMO_MODE||'').toLowerCase()!=='true')throw fail(403,'Demo access is disabled. Set DEMO_MODE=true in the backend environment.');
    const email=String(process.env.ADMIN_EMAIL||'').trim().toLowerCase();
    if(!email||!process.env.AUTH_SECRET||process.env.AUTH_SECRET.length<32)throw fail(503,'Configure ADMIN_EMAIL and a private AUTH_SECRET of at least 32 characters first.');
    return send(res,200,{token:issueToken(email,'demo'),role:'demo',expires_in:28800});
  }
  const session=path==='/api/health'&&method==='GET'?null:readToken(String(req.headers.authorization||'').replace(/^Bearer\s+/i,''));
  if(path!=='/api/health'&&!session)throw fail(401,'Sign in to continue.');
  if(session?.role==='demo'&&method!=='GET')throw fail(403,'Demo access is read-only. Sign in as an administrator to make changes.');
  if (path === '/api/health' && method === 'GET') {
    await one('SELECT 1 ok'); return send(res, 200, { ok: true, database: process.env.DB_NAME || 'digital_library' });
  }
  if (path === '/api/dashboard' && method === 'GET') return send(res, 200, await dashboard(session?.role === 'demo'));
  if (path === '/api/books' && method === 'GET') {
    const q = String(req.query?.q || '').trim(); const cat = Number(req.query?.category || 0);
    const books = await run(`SELECT b.id,b.isbn,b.title,b.description,b.published_year,b.cover_url,
      p.name publisher,c.name category, GROUP_CONCAT(DISTINCT CONCAT(a.first_name,' ',a.last_name) ORDER BY a.last_name SEPARATOR ', ') authors,
      COUNT(DISTINCT bc.id) copies,COUNT(DISTINCT CASE WHEN bc.status='available' THEN bc.id END) available
      FROM books b LEFT JOIN publishers p ON p.id=b.publisher_id LEFT JOIN categories c ON c.id=b.category_id
      LEFT JOIN book_authors ba ON ba.book_id=b.id LEFT JOIN authors a ON a.id=ba.author_id LEFT JOIN book_copies bc ON bc.book_id=b.id
      WHERE b.is_active=1 AND (?='' OR b.title LIKE CONCAT('%',?,'%') OR b.isbn LIKE CONCAT('%',?,'%') OR a.first_name LIKE CONCAT('%',?,'%') OR a.last_name LIKE CONCAT('%',?,'%'))
      AND (?=0 OR b.category_id=?) GROUP BY b.id ORDER BY b.title`, [q,q,q,q,q,cat,cat]);
    return send(res, 200, books);
  }
  if (path === '/api/books' && method === 'POST') {
    const data = await bodyOf(req); const title = required(data.title, 'Title');
    const conn = await db().getConnection();
    try {
      await conn.beginTransaction();
      let categoryId = data.category_id ? number(data.category_id, 'Category') : null;
      if (!categoryId && data.category) {
        const [cats] = await conn.execute('SELECT id FROM categories WHERE name=?', [required(data.category, 'Category')]);
        if (cats[0]) categoryId = cats[0].id; else { const [r] = await conn.execute('INSERT INTO categories(name) VALUES(?)', [data.category.trim()]); categoryId = r.insertId; }
      }
      let publisherId = data.publisher_id ? number(data.publisher_id, 'Publisher') : null;
      if (!publisherId && data.publisher) {
        const [ps] = await conn.execute('SELECT id FROM publishers WHERE name=?', [required(data.publisher, 'Publisher')]);
        if (ps[0]) publisherId = ps[0].id; else { const [r] = await conn.execute('INSERT INTO publishers(name) VALUES(?)', [data.publisher.trim()]); publisherId = r.insertId; }
      }
      const [result] = await conn.execute('INSERT INTO books(isbn,title,description,published_year,publisher_id,category_id,cover_url) VALUES(?,?,?,?,?,?,?)', [data.isbn?.trim() || null,title,data.description?.trim() || null,data.published_year ? number(data.published_year,'Published year',1000) : null,publisherId,categoryId,data.cover_url?.trim() || null]);
      const names = Array.isArray(data.authors) ? data.authors : String(data.author || '').split(',');
      for (const raw of names.map(n=>String(n).trim()).filter(Boolean)) {
        const [existing] = await conn.execute('SELECT id FROM authors WHERE CONCAT(first_name,\' \',last_name)=? LIMIT 1',[raw]);
        if(existing[0]){await conn.execute('INSERT IGNORE INTO book_authors(book_id,author_id) VALUES(?,?)',[result.insertId,existing[0].id]);continue;}
        const parts=raw.split(/\s+/); const first=parts.shift(); const last=parts.join(' ') || 'Unknown';
        const [found] = await conn.execute('SELECT id FROM authors WHERE first_name=? AND last_name=?',[first,last]);
        let authorId=found[0]?.id; if(!authorId){ const [r]=await conn.execute('INSERT INTO authors(first_name,last_name) VALUES(?,?)',[first,last]); authorId=r.insertId; }
        await conn.execute('INSERT IGNORE INTO book_authors(book_id,author_id) VALUES(?,?)',[result.insertId,authorId]);
      }
      const copies=number(data.copy_count ?? 1,'Copy count'); if(copies>100) throw fail(400,'Copy count cannot exceed 100.');
      for(let i=0;i<copies;i++) await conn.execute('INSERT INTO book_copies(book_id,accession_number) VALUES(?,?)',[result.insertId,required(data.accession_prefix || `LIB-${String(result.insertId).padStart(4,'0')}`,'Accession prefix',30)+`-${String(i+1).padStart(2,'0')}`]);
      await conn.commit(); return send(res,201,{id:result.insertId,message:'Book added.'});
    } catch(e){ await conn.rollback(); throw e; } finally { conn.release(); }
  }
  if (path === '/api/categories' && method === 'GET') return send(res,200,await run('SELECT id,name FROM categories ORDER BY name'));
  if (path === '/api/members' && method === 'GET') {
    const q=String(req.query?.q||'').trim(); const members=await run(`SELECT m.id,m.member_number,m.first_name,m.last_name,m.email,m.phone,m.joined_at,m.status,
      COUNT(DISTINCT CASE WHEN l.status='borrowed' THEN l.id END) active_loans FROM members m LEFT JOIN loans l ON l.member_id=m.id
      WHERE (?='' OR CONCAT(m.first_name,' ',m.last_name) LIKE CONCAT('%',?,'%') OR m.member_number LIKE CONCAT('%',?,'%') OR m.email LIKE CONCAT('%',?,'%'))
      GROUP BY m.id ORDER BY m.created_at DESC`,[q,q,q,q]); return send(res,200,session?.role==='demo'?demoSafe(members):members);
  }
  if (path === '/api/members' && method === 'POST') {
    const d=await bodyOf(req); const first=required(d.first_name,'First name',80),last=required(d.last_name,'Last name',80),email=required(d.email,'Email',190);
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw fail(400,'Enter a valid email address.');
    const numberCode=`MEM-${Date.now().toString().slice(-8)}`;
    const r=await run('INSERT INTO members(member_number,first_name,last_name,email,phone) VALUES(?,?,?,?,?)',[numberCode,first,last,email,d.phone?.trim()||null]);
    return send(res,201,{id:r.insertId,member_number:numberCode,message:'Member added.'});
  }
  if (path === '/api/loans' && method === 'GET') {
    const status=String(req.query?.status||'all'); const q=String(req.query?.q||'').trim();
    const loans=await run(`SELECT l.id,l.issued_at,l.due_at,l.returned_at,l.status,l.fine_amount,m.id member_id,m.member_number,
      CONCAT(m.first_name,' ',m.last_name) member_name,b.title,b.isbn,bc.accession_number,
      GREATEST(DATEDIFF(IF(l.status='borrowed',CURDATE(),l.returned_at),l.due_at),0) overdue_days
      FROM loans l JOIN members m ON m.id=l.member_id JOIN book_copies bc ON bc.id=l.copy_id JOIN books b ON b.id=bc.book_id
      WHERE (?='all' OR l.status=?) AND (?='' OR CONCAT(m.first_name,' ',m.last_name) LIKE CONCAT('%',?,'%') OR b.title LIKE CONCAT('%',?,'%') OR m.member_number LIKE CONCAT('%',?,'%'))
      ORDER BY CASE WHEN l.status='borrowed' THEN 0 ELSE 1 END,l.due_at DESC LIMIT 200`,[status,status,q,q,q,q]); return send(res,200,session?.role==='demo'?demoSafe(loans):loans);
  }
  if(path==='/api/loans/issue'&&method==='POST'){
    const d=await bodyOf(req),memberId=number(d.member_id,'Member'),bookId=number(d.book_id,'Book'); const conn=await db().getConnection();
    try{
      await conn.beginTransaction();
      const [members]=await conn.execute("SELECT id FROM members WHERE id=? AND status='active' FOR UPDATE",[memberId]); if(!members[0]) throw fail(404,'Active member not found.');
      const [limits]=await conn.execute("SELECT COUNT(*) n FROM loans WHERE member_id=? AND status='borrowed'",[memberId]); if(limits[0].n>=5) throw fail(409,'This member already has the maximum of 5 active loans.');
      const [copies]=await conn.execute("SELECT id FROM book_copies WHERE book_id=? AND status='available' ORDER BY id LIMIT 1 FOR UPDATE",[bookId]); if(!copies[0]) throw fail(409,'No available copy of this book.');
      const [result]=await conn.execute('INSERT INTO loans(member_id,copy_id,due_at) VALUES(?,?,DATE_ADD(CURDATE(),INTERVAL 14 DAY))',[memberId,copies[0].id]);
      await conn.execute("UPDATE book_copies SET status='borrowed' WHERE id=?",[copies[0].id]); await conn.commit(); return send(res,201,{id:result.insertId,message:'Book issued with a 14-day loan period.'});
    }catch(e){await conn.rollback();throw e;}finally{conn.release();}
  }
  const ret=path.match(/^\/api\/loans\/(\d+)\/return$/);
  if(ret&&method==='POST'){
    const id=number(ret[1],'Loan ID'),conn=await db().getConnection();
    try{
      await conn.beginTransaction(); const [rows]=await conn.execute("SELECT l.id,l.member_id,l.copy_id,l.due_at,l.status FROM loans l WHERE l.id=? FOR UPDATE",[id]); const loan=rows[0];
      if(!loan)throw fail(404,'Loan not found.'); if(loan.status!=='borrowed')throw fail(409,'This book has already been returned.');
      const [[late]]=await conn.execute('SELECT GREATEST(DATEDIFF(CURDATE(),?),0) days',[loan.due_at]); const fine=late.days*5;
      await conn.execute("UPDATE loans SET status='returned',returned_at=NOW(),fine_amount=? WHERE id=?",[fine,id]); await conn.execute("UPDATE book_copies SET status='available' WHERE id=?",[loan.copy_id]);
      if(fine>0)await conn.execute('INSERT INTO fines(loan_id,amount) VALUES(?,?)',[id,fine]);
      await conn.commit();return send(res,200,{message:fine?`Book returned. ₹${fine} fine recorded for ${late.days} overdue day(s).`:'Book returned on time.',fine_amount:fine});
    }catch(e){await conn.rollback();throw e;}finally{conn.release();}
  }
  if(path==='/api/reservations'&&method==='GET'){const rows=await run(`SELECT r.id,r.reserved_at,r.status,b.title,m.member_number,CONCAT(m.first_name,' ',m.last_name) member_name
    FROM reservations r JOIN books b ON b.id=r.book_id JOIN members m ON m.id=r.member_id ORDER BY r.reserved_at DESC LIMIT 200`);return send(res,200,session?.role==='demo'?demoSafe(rows):rows);}
  if(path==='/api/reservations'&&method==='POST'){
    const d=await bodyOf(req); const r=await run('INSERT INTO reservations(member_id,book_id) VALUES(?,?)',[number(d.member_id,'Member'),number(d.book_id,'Book')]);return send(res,201,{id:r.insertId,message:'Reservation added.'});
  }
  const resMatch=path.match(/^\/api\/reservations\/(\d+)\/cancel$/);
  if(resMatch&&method==='POST'){const r=await run("UPDATE reservations SET status='cancelled' WHERE id=? AND status='active'",[number(resMatch[1],'Reservation')]);if(!r.affectedRows)throw fail(404,'Active reservation not found.');return send(res,200,{message:'Reservation cancelled.'});}
  if(path==='/api/fines'&&method==='GET'){const rows=await run(`SELECT f.id,f.amount,f.paid_amount,f.status,f.created_at,CONCAT(m.first_name,' ',m.last_name) member_name,
    m.member_number,b.title FROM fines f JOIN loans l ON l.id=f.loan_id JOIN members m ON m.id=l.member_id
    JOIN book_copies c ON c.id=l.copy_id JOIN books b ON b.id=c.book_id ORDER BY f.created_at DESC`);return send(res,200,session?.role==='demo'?demoSafe(rows):rows);}
  const pay=path.match(/^\/api\/fines\/(\d+)\/pay$/);
  if(pay&&method==='POST'){
    const d=await bodyOf(req),id=number(pay[1],'Fine ID'),conn=await db().getConnection();
    try{await conn.beginTransaction();const [rows]=await conn.execute('SELECT amount,paid_amount,status FROM fines WHERE id=? FOR UPDATE',[id]);const f=rows[0];if(!f)throw fail(404,'Fine not found.');if(f.status==='paid')throw fail(409,'Fine is already paid.');const amount=number(d.amount??(f.amount-f.paid_amount),'Payment amount');if(amount>f.amount-f.paid_amount)throw fail(400,'Payment exceeds the remaining fine balance.');const remaining=f.amount-f.paid_amount-amount;await conn.execute("UPDATE fines SET paid_amount=paid_amount+?,status=? WHERE id=?",[amount,remaining===0?'paid':'partial',id]);await conn.commit();return send(res,200,{message:remaining===0?'Fine paid in full.':`Payment recorded. ₹${remaining} remains.`,remaining});}catch(e){await conn.rollback();throw e;}finally{conn.release();}
  }
  if(path==='/api/reports'&&method==='GET'){
    const [overview,byCategory,byMonth,overdueList,topMembers]=await Promise.all([
      one(`SELECT (SELECT COUNT(*) FROM loans) total_loans,(SELECT COUNT(*) FROM loans WHERE status='borrowed') active_loans,
      (SELECT COUNT(*) FROM loans WHERE status='borrowed' AND due_at<CURDATE()) overdue_loans,
      (SELECT COUNT(DISTINCT member_id) FROM loans WHERE issued_at>=DATE_SUB(CURDATE(),INTERVAL 30 DAY)) active_members_30d,
      (SELECT COALESCE(SUM(amount),0) FROM fines) fines_levied,(SELECT COALESCE(SUM(paid_amount),0) FROM fines) fines_collected`),
      run(`SELECT c.name category,COUNT(DISTINCT b.id) titles,COUNT(DISTINCT cp.id) copies,COUNT(DISTINCT CASE WHEN cp.status='borrowed' THEN cp.id END) borrowed FROM categories c LEFT JOIN books b ON b.category_id=c.id LEFT JOIN book_copies cp ON cp.book_id=b.id GROUP BY c.id ORDER BY titles DESC`),
      run(`SELECT DATE_FORMAT(issued_at,'%Y-%m') month,COUNT(*) issues FROM loans WHERE issued_at>=DATE_SUB(CURDATE(),INTERVAL 12 MONTH) GROUP BY DATE_FORMAT(issued_at,'%Y-%m') ORDER BY month`),
      run(`SELECT m.member_number,CONCAT(m.first_name,' ',m.last_name) member_name,b.title,l.due_at,DATEDIFF(CURDATE(),l.due_at) overdue_days FROM loans l JOIN members m ON m.id=l.member_id JOIN book_copies cp ON cp.id=l.copy_id JOIN books b ON b.id=cp.book_id WHERE l.status='borrowed' AND l.due_at<CURDATE() ORDER BY l.due_at`),
      run(`SELECT m.member_number,CONCAT(m.first_name,' ',m.last_name) member_name,COUNT(l.id) total_borrows FROM loans l JOIN members m ON m.id=l.member_id GROUP BY m.id ORDER BY total_borrows DESC LIMIT 5`)
    ]);return send(res,200,{overview,byCategory,byMonth,overdueList:session?.role==='demo'?demoSafe(overdueList):overdueList,topMembers:session?.role==='demo'?demoSafe(topMembers):topMembers});
  }
  return send(res,404,{error:'Endpoint not found.'});
});
