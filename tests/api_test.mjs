const B=(process.env.IAR_API||'http://127.0.0.1:8080')+'/api';let fails=0;
const ok=(c,m)=>{if(!c){fails++;console.log('FAIL',m)}else console.log('ok  ',m)};
async function call(t,method,path,body){const r=await fetch(B+path,{method,headers:{'Content-Type':'application/json',...(t?{Authorization:'Bearer '+t}:{})},body:body?JSON.stringify(body):undefined});const tx=await r.text();let j;try{j=JSON.parse(tx)}catch{j=tx}return{s:r.status,j}}
const login=async u=>(await call(null,'POST','/auth/login',{login:u,password:'Mit@12345'})).j.token;
const deo=await login('deo.central'),coe=await login('coe.office'),dcci=await login('dcci'),ha=await login('hof.army'),hn=await login('hof.navy'),adm=await login('sa.admin');
ok(deo&&coe&&dcci&&ha&&hn&&adm,'all logins');
let r=await call(null,'POST','/auth/login',{login:'hof.navy',password:'wrong'});ok(r.s===401,'wrong password 401');
r=await call(deo,'GET','/meta');ok(r.s===200&&r.j.courses.length===2,'meta');
r=await call(deo,'GET','/dashboard');ok(r.s===200&&r.j.progress.length===2,'dashboard deo with progress');
r=await call(ha,'GET','/assessments');ok(r.s===200&&r.j.rows.length===0,'HOF sees nothing during entry');
r=await call(ha,'GET','/assessments/1');ok(r.s===403,'HOF direct access blocked 403');
r=await call(deo,'GET','/assessments/1');ok(r.s===200&&r.j.items===undefined&&r.j.data.marks,'DEO sees marks but no results');
r=await call(coe,'GET','/assessments/1');ok(r.j.items&&r.j.totals,'COE sees results');
// admin adds subject
r=await call(adm,'POST','/subjects',{name:'Strategic Studies Seminar',max:50,item:'geopol',semester_id:2,course_ids:[1],tac:false,log:false});ok(r.s===200,'admin adds subject');const ns=r.j.id;
r=await call(deo,'POST','/subjects',{name:'x',max:5,item:'geopol',semester_id:2,course_ids:[1]});ok(r.s===403,'deo cannot add subject');
r=await call(deo,'GET','/subjects?course_id=1');ok(r.j.rows.some(s=>s.id===ns),'new subject appears for course');
// marks sheet
r=await call(deo,'GET',`/marks/sheet?course_id=1&batch=I&subject_id=${ns}`);ok(r.s===200&&r.j.rows.length===10,'marks sheet rows');
const ent=r.j.rows.map((x,i)=>({id:x.id,marks:String(30+i)}));
r=await call(deo,'PUT','/marks/sheet',{course_id:1,batch:'I',subject_id:ns,entries:[{id:1,marks:'60'}]});ok(r.s===422,'over max rejected');
r=await call(deo,'PUT','/marks/sheet',{course_id:1,batch:'I',subject_id:ns,entries:ent});ok(r.s===200&&r.j.changed===10,'marks saved');
r=await call(deo,'GET','/marks/readiness?course_id=1&batch=I');ok(r.j.rows.filter(x=>x.ready).length>=8,'readiness '+r.j.rows.filter(x=>x.ready).length);
// enrol new student
r=await call(deo,'POST','/assessments',{ic:'IC12345K',service:'Army',rank:'Maj',first:'Karan',surname:'Mehra',corps:'Signals',course_id:1,batch:'I',assessment_date:'2026-07-01',marks:{1:'15'}});ok(r.s===200&&r.j.ref_no==='AR-1013','enrol '+r.j.ref_no);const nid=r.j.id;
r=await call(deo,'POST','/assessments',{ic:'IC11111H',service:'Army',rank:'Maj',first:'X',surname:'Y',corps:'Signals',course_id:1,batch:'I'});ok(r.s===422&&r.j.errors.some(e=>e.type==='duplicate'),'duplicate IC blocked');
r=await call(deo,'PUT','/assessments/'+nid,{rank:'Cdr'});ok(r.s===422&&r.j.errors[0].field==='rank','rank vs service logic');
r=await call(deo,'POST','/assessments/validate',{id:nid,stage:'deo',data:{}});ok(r.j.summary.status==='Pending Correction'&&r.j.summary.missing>10,'validate summary');
r=await call(deo,'POST',`/assessments/${nid}/submit-final`);ok(r.s===422,'incomplete final submit refused');
// bulk final
r=await call(deo,'POST','/assessments/submit-final-bulk',{ids:[1,2,3,4,5,6,7,8,9,10]});ok(r.j.submitted.length>=8,'bulk final '+r.j.submitted.length+' skipped '+r.j.skipped.length);
r=await call(ha,'GET','/assessments?group=hof');ok(r.s===200&&r.j.rows.length>=4&&r.j.rows.every(x=>x.service==='Army'),'HOF army queue '+r.j.rows.length);
const a1=r.j.rows[0].id;
r=await call(ha,'GET','/assessments/'+a1);ok(r.j.items&&!r.j.totals&&!r.j.data.marks&&r.j.actions.includes('hof_inputs'),'HOF grades only, no marks');
r=await call(hn,'GET','/assessments/'+a1);ok(r.s===403,'Navy HOF blocked on Army record');
r=await call(ha,'GET',`/assessments/${a1}/pen-drafts`);ok(r.j.drafts.length===3&&!r.j.drafts[0].includes('{'),'pen drafts filled ('+r.j.band+')');
const pen=r.j.drafts[0];
r=await call(ha,'POST',`/assessments/${a1}/hof-inputs`,{pen_picture:'short',trg:'Y'});ok(r.s===422,'HOF input validation');
r=await call(ha,'POST',`/assessments/${a1}/hof-inputs`,{pen_picture:pen,trg:'N',adm:'N',wks:'Y'});ok(r.s===200&&r.j.status==='PENDING_COE','HOF inputs → pending COE');
// COE approve with OTP
r=await call(coe,'POST','/otp',{purpose:'test'});ok(r.j.otp_id&&r.j.demo_code,'otp issued');const otp=r.j;
r=await call(coe,'POST','/approvals/coe',{ids:[a1],otp_id:otp.otp_id,code:'000000'});ok(r.s===422,'wrong OTP rejected');
r=await call(coe,'POST','/approvals/coe',{ids:[a1],otp_id:otp.otp_id,code:otp.demo_code});ok(r.s===200&&r.j.approved.length===1,'COE approved');
r=await call(coe,'POST','/approvals/coe',{ids:[a1],otp_id:otp.otp_id,code:otp.demo_code});ok(r.s===422,'OTP single use');
r=await call(dcci,'GET','/assessments/'+a1);ok(r.j.actions.includes('dcci_approve')&&!r.j.data.marks,'DCCI sees, no marks');
r=await call(dcci,'POST','/approvals/dcci',{ids:[a1]});ok(r.j.approved.length===1,'DCCI final');
// reports
r=await call(adm,'POST',`/assessments/${a1}/report`);ok(r.s===403,'admin cannot generate report');
r=await call(coe,'POST',`/assessments/${a1}/report`);ok(r.s===200&&r.j.report.report_no.startsWith('MIT/IAR/DSTSC-I/'),'report generated '+r.j.report?.report_no);
const rid=r.j.report.id;ok(Object.keys(r.j.grades).length===15&&r.j.employment.ops,'report grades+employment');
r=await call(coe,'POST',`/reports/${rid}/printed`);ok(r.s===200,'printed');
// amendment
r=await call(deo,'GET','/assessments/'+a1);ok(r.j.actions.includes('amend_request'),'deo can request correction');
const sid=r.j.subjects.find(s=>s.code==='staffd').id;
r=await call(deo,'POST',`/assessments/${a1}/amendments`,{reason:'Re-evaluation',data:{marks:{[sid]:'55'}}});ok(r.s===200&&r.j.status==='AMEND_PENDING','correction requested');
r=await call(ha,'GET','/assessments/'+a1);ok(r.s===403||!r.j.pending||r.j.pending.changes.length===0,'HOF does not see marks change');
r=await call(coe,'GET','/amendments');const am=r.j.rows.find(x=>x.state==='Pending');ok(am&&am.changes[0].new_value==='55','amendment list');
r=await call(coe,'POST','/otp',{purpose:'amend'});const o2=r.j;
r=await call(coe,'POST',`/amendments/${am.id}/approve`,{otp_id:o2.otp_id,code:o2.demo_code});ok(r.s===200&&r.j.status==='PENDING_DCCI'&&r.j.version===2,'correction approved → DCCI, v2');
// results & csv
r=await call(coe,'GET','/results?course_id=1&batch=I');ok(r.s===200&&r.j.rows.length===11&&r.j.subjects.length===21,'results sheet');
r=await call(ha,'GET','/results?course_id=1&batch=I');ok(r.s===403,'HOF cannot see results sheet');
const c=await fetch(B+'/results/csv?course_id=1&batch=I',{headers:{Authorization:'Bearer '+coe}});const csv=await c.text();ok(c.status===200&&csv.split('\n').length>=12,'csv');
// admin
r=await call(adm,'POST','/users',{login:'deo.new',name:'New DEO',role:'deo'});ok(r.j.temporary_password,'create user');
const nt=await login('deo.new');ok(!nt,'temp password not the demo one');
const tl=(await call(null,'POST','/auth/login',{login:'deo.new',password:r.j.temporary_password})).j;ok(tl.user.must_change_password,'must change password');
r=await call(tl.token,'GET','/assessments');ok(r.s===403&&r.j.code==='password_change_required','blocked until change');
r=await call(tl.token,'POST','/auth/change-password',{current:'x',new:'weak'});ok(r.s===422,'policy');
r=await call(adm,'GET','/audit');ok(r.j.rows.length>20,'audit '+r.j.rows.length);
r=await call(adm,'GET','/backup');ok(r.j.assessments.length===13,'backup');
r=await call(coe,'PUT','/settings',{ops_pct:'66'});ok(r.s===200&&r.j.ops_pct==='66','coe criteria');
r=await call(coe,'PUT','/settings',{session_timeout_min:'99'});ok(r.j.session_timeout_min==='15','coe cannot change system params');
r=await call(deo,'POST','/auth/logout');r=await call(deo,'GET','/meta');ok(r.s===401,'logout revokes');
console.log(fails?`\n${fails} FAILED`:'\nALL PASSED');
