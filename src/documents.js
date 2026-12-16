const anyOp=(ops,f)=>ops.some(f);
function mergeLids(arr){
  const out=[...arr];
  for(let i=0;i<out.length;i++){
    const m=out[i]&&out[i].match(/^(.*?)\s?верхних век$/);
    if(!m)continue;
    const pre=m[1]?m[1]+" ":"";
    const j=out.findIndex((x,jj)=>jj!==i&&x===pre+"нижних век");
    if(j>=0){out[i]=pre+"верхних и нижних век";out.splice(j,1);if(j<i)i--;}
  }
  return out;
}
function opNames(ops){return ops.map(o=>o.name).join(", ")||BLANK;}
function opCodes(ops){return uniq(ops.flatMap(o=>o.code.split(/,\s*/)).filter(Boolean)).join(", ")||BLANK;}
function joinComplaints(ops){
  let arr=mergeLids(uniq(ops.map(o=>o.complaint)));
  const AGE="эстетический дискомфорт от возрастных изменений ";
  const ages=arr.filter(s=>s.startsWith(AGE)).map(s=>s.slice(AGE.length));
  if(ages.length>1){
    const merged=AGE+mergeLids(ages).join(", ");
    const first=arr.findIndex(s=>s.startsWith(AGE));
    arr=arr.filter(s=>!s.startsWith(AGE));arr.splice(first,0,merged);
  }
  const ED="эстетический дискомфорт от ";
  if(arr.length>1&&arr[0].startsWith(ED))arr=[arr[0]].concat(arr.slice(1).map(s=>s.startsWith(ED)?s.slice(ED.length):s));
  return arr.join(", ")||"эстетический дискомфорт";
}
function localText(ops){return uniq(ops.map(o=>o.local)).map((s,i)=>i?ucFirst(s):s).join(" ")||BLANK;}
function diagText(ops){
  const groups = new Map(), plain = [];
  for (const op of ops) for (const part of op.diag.split(/[;\n]/).map(s=>s.trim()).filter(Boolean)) {
    const match = part.match(/^([A-ZА-Я]\d{2}(?:\.\d+)?)\s+(.+)$/i);
    if (!match) { plain.push(part.replace(/\.$/,"")); continue; }
    const code = match[1].toUpperCase();
    if (!groups.has(code)) groups.set(code,[]);
    groups.get(code).push(match[2].replace(/\.$/,""));
  }
  return [...[...groups].map(([code,texts])=>code+" "+uniq(texts).join(". ")+"."),...uniq(plain).map(t=>t+".")].join(" ")||BLANK;
}
function tails(ops){return uniq(ops.map(o=>o.tail).filter(Boolean)).join(", ");}
function bloodLine(c){
  if(!c.blood)return '<b>Группа крови</b> '+BLANK+'; <b>резус-принадлежность</b> '+BLANK+'; <b>антиген К1 системы Kell</b> '+BLANK;
  const b=BLOOD_TXT[c.blood];
  return '<b>Группа крови</b> '+b.group+'; <b>резус-принадлежность</b> '+b.rh+'; <b>антиген К1 системы Kell</b> '+BLANK;
}
function physShort(c,ops,v,postop){
  const nose=postop&&anyOp(ops,o=>o.zone==="nose")
    ?"Носовое дыхание затруднено (внутриносовые сплинты, фиксирующая повязка)":"Дыхание через нос - свободное";
  const x=c.vit[v];
  return T.physShort.replace("{HR}",x.HR||BLANK).replace("{BP}",x.BP||BLANK).replace("{T}",x.T||BLANK).replace("{NOSE}",nose);
}

function protocolParts(c,ops){
  const intro = c.A.intro+" после трехкратной обработки операционного поля растворами антисептиков выполнено вмешательство.";
  const common = ops.filter(o=>o.shared&&o.finish);
  const share = common.length>1 && (new Set(common.map(o=>o.finish)).size===1 ||
    common.every(o=>START_OPS[o.key]?.finish===o.finish));
  const stages = ops.map(o=>({key:o.key, title:ops.length>1?ucFirst(o.name):"",
    text:[o.position,ucFirst(o.protocolText),share&&common.includes(o)?"":o.finish].filter(Boolean).join("\n")}));
  const final = share ? (common.find(o=>o.key==="smas")||common.find(o=>o.key==="endobrow")||common[0]).finish : "";
  return {intro,stages,final};
}
function durationMin(c,ops){let m=10;ops.forEach(o=>m+=o.dur||40);return ops.length?m:60;}
function durationStr(m){return pad(Math.floor(m/60))+" час. "+pad(m%60)+" мин.";}
function hmToMin(t){const a=t.split(":");return (+a[0])*60+(+a[1]);}
function minToHM(x){return pad(Math.floor(x/60)%24)+":"+pad(x%60);}
function hmToText(t){if(!t)return BLANK; const a=t.split(":");return fmtTime(+a[0],+a[1]);}
function minToText(x){return fmtTime(Math.floor(x/60)%24,x%60);}
function opTimes(c,ops){
  const s=hmToMin(c.opStart||"10:00");
  let e=c.opEnd?hmToMin(c.opEnd):s+durationMin(c,ops);
  if(e<=s)e+=24*60;
  return {s,e,dur:e-s};
}

function clinicHeader(){
  return (profile.header.logo?PC('<img class="clinic-logo" src="'+esc(profile.header.logo)+'" alt="Логотип">'):"")
       + profileHeaderLines().map((line,i)=>PC(i<2?"<b>"+esc(line)+"</b>":esc(line))).join("")
       + (profileHeaderLines().length||profile.header.logo?PB():"");
}
function docHeader(c,date,who,showBirthDate=false){
  return clinicHeader()
       + P('Дата: '+fmtDate(date))
       + P('Пациент: '+esc((c.card?c.card+" ":"")+c.fioText))
       + P((showBirthDate?'Дата рождения (возраст): ':'Возраст: ')+(c.dob?fmtDMY(c.dob)+" ("+ageAt(c.dob,date)+")":"__.__.____ (__)"))
       + P('Врач: <b>'+esc(who?who.name:c.doctors.map(d=>d.name).join(", "))+'</b>')
       + PB();
}
function signBlock(c,who){
  return PB()
       + P('<b>Фамилия, имя, отчество врача, должность, специальность:</b>')
       + (who?[who]:c.doctors).map(d=>P(esc(d.position)+(d.specialty?', '+esc(d.specialty):'')+' '+esc(d.name)+' <b>подпись________________________________</b>')).join("");
}
function specOf(pos,dat){const p=String(pos||"").toLowerCase();
  const L=[[/челюстно-лицев/,"челюстно-лицевому хирургу","челюстно-лицевого хирурга"],[/акушер|гинеколог/,"акушеру-гинекологу","гинеколога"],
    [/оториноларинголог|лор/,"оториноларингологу","оториноларинголога"],[/уролог/,"урологу","уролога"],[/дерматовенеролог/,"дерматовенерологу","дерматовенеролога"],
    [/пластическ/,"пластическому хирургу","пластического хирурга"],[/хирург/,"хирургу","хирурга"]];
  const m=L.find(x=>x[0].test(p));return m?(dat?m[1]:m[2]):(dat?"пластическому хирургу":"специалиста");}
const morbi=c=>T.morbi.replace("обратился/-лась",c.sex==="m"?"обратился":"обратилась").replace("пластическому хирургу",specOf(c.position,true));
function anamLife(c){
  if(c.anamnesis)return BLmulti('АНАМНЕЗ ЖИЗНИ:',c.anamnesis.replace(/^\s*анамнез жизни\s*[:.\-]?\s*/i,''));
  return P('<b>АНАМНЕЗ ЖИЗНИ: АЛЛЕРГОАНАМНЕЗ:</b> '+esc(c.allergy))
       + BL('ПЕРЕНЕСЕННЫЕ ЗАБОЛЕВАНИЯ:',esc(c.past))
       + P(esc(T.negatives))
       + BL('ХРОНИЧЕСКИЕ ЗАБОЛЕВАНИЯ:',esc(c.chronic))
       + BL('ПОСТОЯННАЯ ТЕРАПИЯ:',esc(c.therapy))
       + BL('ВРЕДНЫЕ ПРИВЫЧКИ:',esc(c.habits))
       + BL('НАСЛЕДСТВЕННОСТЬ:',esc(c.heredity));
}
function diagBlock(c,heading,withCodes=false){
  function diagnosis(label,value){
    const missing=withCodes&&value!=="нет"&&!/[A-Z]\d{2}/i.test(value);
    return BL(label,esc(value))+(missing?BL('Код по МКБ:',BLANK):"");
  }
  return P('<b>'+heading+'</b>')
       + diagnosis('Основное заболевание:',c.diagAll)
       + diagnosis('Осложнения основного заболевания:',c.compl)
       + diagnosis('Внешняя причина при травмах, отравлениях (при наличии):',c.externalCause||BLANK)
       + diagnosis('Сопутствующие заболевания:',c.concom)
       + BL('Дополнительные сведения о заболевании:',BLANK);
}
function labsHtml(c){
  if(!c.labs)return P(bloodLine(c))+P(BLANK);
  return linesP(c.labs.replace(/^\s*(результаты (медицинского )?обследования|проведенные обследования)\s*[:.\-]?\s*/i,''));
}
function docShell(tag,bodyHtml,key=tag,editScope=""){
  return '<div class="sheet" data-page="'+esc(key)+'"'+(editScope?' data-edit-scope="'+esc(editScope)+'"':'')+'><div class="doctag">'+esc(tag)+'</div>'
       + '<div class="docbody" style="font-family:\'Times New Roman\',Times,serif;font-size:11pt;line-height:1.15;color:#000">'
       + bodyHtml + '</div></div>';
}

function buildConsult(c,part){
  const ops=part.ops, who=part.who, D=part.date||c.dConsult||c.dop;
  let h=docHeader(c,D,who);
  h+=PC('<b>ПЕРВИЧНЫЙ ПРИЕМ</b>');
  h+=PB();
  h+=BL('ЖАЛОБЫ:',esc(part.ext?(c.ext.complaint||BLANK):joinComplaints(ops)));
  h+=BL('АНАМНЕЗ ЗАБОЛЕВАНИЯ:',part.ext?'в течение длительного времени испытывает дискомфорт от вышеуказанных жалоб':'в течение длительного времени испытывает эстетический дискомфорт от вышеуказанных жалоб');
  h+=anamLife(c);
  h+=BL('ЛОКАЛЬНЫЙ СТАТУС:',esc(part.local));
  h+=BL('Предварительный диагноз:',esc(part.diag));
  h+=P('<b>План обследования:</b>');
  T.consultPlan.forEach((t,i)=>h+=P((i+1)+'. '+esc(t)));
  h+=BL('Обоснование предварительного диагноза (диагноза при поступлении):',T.justify);
  h+=BL('Обоснование оказания медицинской помощи в стационарных условиях, в условиях дневного стационара:',T.inpatient);
  h+=BL('План лечения:','проведение планового хирургического вмешательства '+esc(c.A.plan)+' - '+esc(opNames(ops))+'.');
  h+=signBlock(c,who);
  return docShell("Первичный приём (консультация)"+(c.doctors.length>1?" - "+who.name:""),h,"consult-"+part.key);
}

function buildConsults(c){return c.parts.map(p=>buildConsult(c,p));}

function buildPrimary(c,ops){
  const D=c.dop;
  let h=docHeader(c,D,c.doctors[0]);
  h+=PC('<b>ПЕРВИЧНЫЙ ОСМОТР</b>');
  h+=PC('лечащим врачом в отделении');
  h+=PC(fmtDate(D)+' время: '+hmToText(c.tPrimary));
  h+=PB();
  h+=BL('ЖАЛОБЫ:',esc(joinComplaints(ops)));
  h+=BL('АНАМНЕЗ ЗАБОЛЕВАНИЯ:',esc(morbi(c)));
  h+=anamLife(c);
  if(!c.anamnesis)h+=BL('Имплантированные медицинские изделия в анамнезе:',esc(c.implHist));
  h+=BL('СВЕДЕНИЯ О ЛИСТКЕ НЕТРУДОСПОСОБНОСТИ (ПРИ НАЛИЧИИ):','№ ________, период освобождения от работы до поступления: ________________');
  h+=P('<b>ФИЗИКАЛЬНОЕ ИССЛЕДОВАНИЕ, ЛОКАЛЬНЫЙ СТАТУС:</b>');
  T.physLong.replace("{HR}",c.vit.adm.HR||BLANK).replace("{BP}",c.vit.adm.BP||BLANK).replace("{T}",c.vit.adm.T||BLANK).replace("{H}",c.height||"___").replace("{W}",c.weight||"___")
    .split("\n").forEach(line=>h+=P(esc(line)));
  h+=BL('ЛОКАЛЬНЫЙ СТАТУС:',esc(c.localAll));
  h+=diagBlock(c,'ПРЕДВАРИТЕЛЬНЫЙ ДИАГНОЗ (ДИАГНОЗ ПРИ ПОСТУПЛЕНИИ):',true);
  h+=BL('Обоснование предварительного диагноза (диагноза при поступлении):',T.justify);
  h+=BL('Обоснование оказания медицинской помощи в стационарных условиях, в условиях дневного стационара:',T.inpatient);
  h+=BL('Выполнены медицинские вмешательства:',T.doneInterv);
  h+=BL('План обследования:','консультация врача - терапевта, врача - анестезиолога');
  h+=BL('План лечения:','проведение планового хирургического вмешательства '+esc(c.A.plan)+' - '+esc(opNames(ops)));
  h+=BL('Назначения:',BLANK);
  h+=signBlock(c,c.doctors[0]);
  return docShell("Первичный осмотр",h);
}

function admissionStamp(c){
  const date=c.admissionDate?fmtDate(new Date(c.admissionDate+"T00:00:00")):"__.__.____";
  return date+" время: "+hmToText(c.admissionTime);
}
function buildPreop(c,ops){
  const D=c.dop;
  let h=docHeader(c,D,null,true);
  h+=PC('<b>ПРЕДОПЕРАЦИОННЫЙ ЭПИКРИЗ</b>');
  h+=PC(fmtDate(D)+' время: '+hmToText(c.tPreop));
  h+=BL('Дата и время поступления:',admissionStamp(c));
  h+=diagBlock(c,'ДИАГНОЗ:');
  h+=BL('Особенности анамнеза:','аллергические реакции на лекарственные препараты, пищевая аллергия или иные виды непереносимости в анамнезе, с указанием типа и вида аллергической реакции - '+esc(c.allergy));
  h+=BL('Постоянный прием лекарственных препаратов:',esc(c.therapy));
  h+=BL('Наличие имплантированных медицинских изделий:',esc(c.implHist));
  h+=BL('ФИЗИКАЛЬНОЕ ИССЛЕДОВАНИЕ:',esc(physShort(c,ops,"adm",false)));
  h+=P('ШКГ: ___ баллов, пульс: ___ в минуту, сатурация: ___ %, рост: '+esc(c.height||"___")+' см, масса тела: '+esc(c.weight||"___")+' кг.');
  h+=P('Подкожно-жировая клетчатка, костно-мышечная система: ________. Аускультация лёгких, перкуссия и аускультация сердца: ________. Размеры печени и селезёнки, см: ________. Кратность стула: ____. Ректальное исследование, мочеполовая система, менингеальные симптомы: ________.');
  h+=BL('ЛОКАЛЬНЫЙ СТАТУС:',esc(c.localAll));
  h+=P('<b>РЕЗУЛЬТАТЫ МЕДИЦИНСКОГО ОБСЛЕДОВАНИЯ:</b>');
  h+=labsHtml(c);
  h+=BL('Дополнительные сведения:',BLANK);
  h+=BL('Обоснование необходимости проведения оперативного вмешательства (операции), медицинские показания, планируемое оперативное вмешательство (операция), планируемый вид анестезиологического пособия:',
     'на основании жалоб, сбора анамнеза, физикального и инструментального обследований, установленного диагноза планируется проведение планового хирургического вмешательства '+esc(c.A.preop)+' - '+esc(opNames(ops)));
  h+=BL('Противопоказания к операции:',BLANK);
  h+=BL('Сведения о наличии информированного добровольного согласия на оперативное вмешательство (операцию):','________, дата подписания пациентом: __.__.____');
  h+=signBlock(c);
  return docShell("Предоперационный эпикриз",h);
}

function lossInMl(value){
  const text=value.trim();
  if(/^\d+(?:[.,]\d+)?$/.test(text))return text+" мл";
  if(/\d\s*мл(?![а-я])/i.test(text))return esc(text);
  return BLANK+" мл"+(text?" ("+esc(text)+")":"");
}

function protocolTeam(c){
  function member(role,id,name,position,specialty){
    if(!name||name===BLANK||/^(-+|нет)$/i.test(name.trim()))return "";
    const selected=$(id+"Sel")?.value;
    const record=profile.staff.find(item=>item.id===selected&&item.name.trim()===name);
    const details=[name,position??record?.position,specialty??record?.specialty].filter(Boolean).join(", ");
    return P('<b>'+role+':</b> '+esc(details)+' <b>подпись________________</b>')
      .replace('<p ','<p data-edit-key="participant-'+id+'" ');
  }
  let h=P('<b>Состав оперирующей бригады:</b>');
  h+=member('оперирующий врач','doctor',c.doctor,c.doctorPosition,c.specialty);
  h+=member('ассистирующий врач','assistant',c.assistant);
  if(c.doc2){
    h+=member('оперирующий врач','doctor2',c.doc2.name,c.doc2.recordedPosition);
    h+=member('ассистирующий врач','assistant2',c.doc2.assistant);
  }
  if(c.ext){
    h+=member('оперирующий врач','external',c.ext.name,c.ext.recordedPosition);
    h+=member('ассистирующий врач','extAsst',c.ext.asst);
  }
  h+=member('операционная медицинская сестра','nurse',c.nurse);
  if(c.anest!=="local"){
    const team=member('врач-анестезиолог-реаниматолог','anesth',c.anesth)
      +member('медицинская сестра-анестезист','anesNurse',c.anesNurse);
    if(team)h+=P('<b>Состав бригады анестезиологии-реанимации:</b>')+team;
  }
  return h;
}

function buildProtocol(c,ops){
  const D=c.dop, ot=opTimes(c,ops);
  const endDate=ot.e>=24*60?addDays(D,1):D;
  const names=opNames(ops), impl=anyOp(ops,o=>o.implant);
  let h=docHeader(c,D,null,true);
  h+=PC('<b>ПРОТОКОЛ ОПЕРАТИВНОГО ВМЕШАТЕЛЬСТВА (ОПЕРАЦИИ)</b>');
  h+=BL('Номер протокола:',esc(c.protocolNumber||BLANK));
  h+=BL('Дата и время начала оперативного вмешательства (операции):',fmtDate(D)+' '+hmToText(c.opStart));
  h+=BL('Дата и время окончания оперативного вмешательства (операции):',c.opEnd?fmtDate(endDate)+' '+hmToText(c.opEnd):BLANK);
  h+=BL('Продолжительность оперативного вмешательства (операции):',c.opStart&&c.opEnd?durationStr(ot.dur):BLANK);
  h+=BL('Наименование оперативного вмешательства (операции):',esc(ucFirst(names)));
  h+=BL('Код согласно номенклатуре медицинских услуг:',esc(opCodes(ops)));
  h+=diagBlock(c,'ДИАГНОЗ ДО ОПЕРАТИВНОГО ВМЕШАТЕЛЬСТВА (ОПЕРАЦИИ):');
  h+=BL('Премедикация (наименование лекарственных препаратов, лекарственная форма, дозировка, способ введения):',BLANK);
  h+=P(bloodLine(c));
  h+=BL('иные сведения групповой принадлежности крови (при наличии):',BLANK);
  h+=BL('Степень риска оперативного вмешательства (операции):',esc(c.opRisk||BLANK));
  h+=BL('План оперативного вмешательства (операции):',esc(names));
  h+=P('<b>ОПИСАНИЕ ОПЕРАТИВНОГО ВМЕШАТЕЛЬСТВА (ОПЕРАЦИИ):</b>');
  c.protoLines.forEach(({key,text})=>h+=P(esc(text)).replace('<p ', '<p data-edit-key="'+esc(key)+'" '));
  h+=BL('Оставлено в ране (количество):','тампоны _____, дренажи _____');
  h+=BL('Осложнения, возникшие в ходе оперативного вмешательства (операции):',esc(c.opComplications||BLANK));
  h+=BL('Использование медицинских изделий (оборудования):',anyOp(ops,o=>o.piezo)?'Piezotome CUBE':BLANK);
  h+=BL('Подсчет операционного материала:','инструменты: '+esc(c.instruments||BLANK)+', салфетки: '+esc(c.swabs||BLANK));
  h+=BL('Кровопотеря во время оперативного вмешательства (операции):',lossInMl(c.bloodLoss));
  h+=BL('Вид анестезиологического пособия:',esc(c.A.type));
  h+=diagBlock(c,'ДИАГНОЗ ПОСЛЕ ОПЕРАТИВНОГО ВМЕШАТЕЛЬСТВА (ОПЕРАЦИИ):');
  h+=BL('Имплантированные медицинские изделия:',impl
    ?'эндопротезы молочных желез '+esc(implText(c))+', количество: '+esc(c.implCount||BLANK)+
      ', возможные противопоказания к МРТ: '+esc(c.implMRI||BLANK)
    :BLANK);
  h+=BL('Назначения:',esc(c.abx||BLANK));
  if(c.protocolTreatment)h+=BLmulti('Фактически применённые препараты и изделия:',c.protocolTreatment);
  h+=BL('Операционный материал, взятый для проведения морфологического исследования:',esc(c.specimen||BLANK));
  h+=BL('Операционный материал направлен:',esc(c.specimenTo||BLANK));
  h+=P('<b>Персонал, участвующий в операции (ФИО, должность, специальность, подпись):</b>');
  h+=protocolTeam(c);
  return docShell("Протокол операции",h);
}

const anyDress=ops=>anyOp(ops,o=>o.dress);
function postopLocal(c,ops,withDressing){
  const t=tails(ops);
  return 'п/о область без особенностей, чувствительна при пальпации, с умеренным отеком'+(t?', '+t:'')
       + (withDressing&&anyDress(ops)?', '+T.dressing:'');
}
function examBlock(c,ops,date,time,kind){
  const morning=kind==="mid"||kind==="final";
  let h=docHeader(c,date,c.doctors[0]);
  h+=PC('<b>ОСМОТР ЛЕЧАЩИМ ВРАЧОМ</b>');
  h+=PC(fmtDate(date)+' время: '+hmToText(time));
  h+=PB();
  h+=BL('Жалобы:','слабость, чувствительность в области проведенного хирургического вмешательства');
  h+=BL('Анамнез заболевания (дополнения к анамнезу):','в течение длительного времени испытывает эстетический дискомфорт от вышеуказанных жалоб, в плановом порядке проведено хирургическое вмешательство - '+esc(opNames(ops))+' от '+fmtDate(c.dop));
  h+=BL('Анамнез жизни (дополнения к анамнезу):','без изменений');
  h+=P('<b>Физикальное исследование (его изменение):</b>');
  h+=P(esc(physShort(c,ops,morning?"disch":"post",true)));
  h+=BL('Локальный статус (его изменение):',esc(postopLocal(c,ops,morning)));
  h+=diagBlock(c,'ДИАГНОЗ:');
  h+=BL('Обоснование диагноза (при наличии дополнительных сведений):',T.justify+', проведенных медицинских вмешательств');
  h+=BL('Назначения:',esc(kind!=="final"&&c.abx?c.abx:BLANK));
  h+=BL('Выполнены медицинские вмешательства:',T.examInterv+(morning&&anyDress(ops)?', медицинская перевязка, обработка послеоперационных швов':''));
  h+=BL('План обследования (дополнения к плану):','консультация врача - терапевта, врача - анестезиолога');
  h+=BL('План лечения (дополнения к плану):',kind==="final"||kind==="day"
      ?'выписать на амбулаторное наблюдение и дальнейшее лечение согласно выписному эпикризу'
      :'динамическое наблюдение в условиях стационара');
  h+=signBlock(c,c.doctors[0]);
  return h;
}
function buildExams(c,ops){
  if(!c.overnight)return [docShell("Осмотр лечащим врачом",examBlock(c,ops,c.dop,c.tDay,"day"),"day")];
  const out=[docShell("Осмотр лечащим врачом (вечер дня операции)",examBlock(c,ops,c.dop,c.tEve,"eve"),"evening")];
  for(let i=1;i<=c.nights;i++){
    const d=addDays(c.dop,i);
    out.push(docShell("Осмотр лечащим врачом (утро "+fmtShort(d)+(i===c.nights?", выписка":"")+")",examBlock(c,ops,d,c.tMor,i===c.nights?"final":"mid"),"morning-"+i));
  }
  return out;
}

function stayLines(c,Dend){
  const org=profile.header;
  const sex=c.recordedSex==="f"?"женский":c.recordedSex==="m"?"мужской":BLANK;
  let h=BL('Наименование медицинской организации (ФИО ИП):',esc(org.entity||org.clinic||BLANK));
  h+=BL('ОГРН (ОГРНИП):',esc(org.ogrn||BLANK));
  h+=BL('Наименование отделения (структурного подразделения):',esc(org.department||BLANK));
  h+=BL('Номер медицинской карты:',esc(c.card||BLANK));
  h+=BL('Фамилия, имя, отчество пациента:',esc(c.fioText));
  h+=P('<b>Дата рождения:</b> '+(c.dob?fmtDMY(c.dob):"__.__.____")+' <b>Пол:</b> '+sex);
  h+=BL('Регистрация по месту жительства:',esc(c.residence||BLANK));
  h+=BL('Регистрация по месту пребывания:',esc(c.stayAddress||BLANK));
  const option=(key,text)=>c.careSetting===key?'<u>'+text+'</u>':text;
  h+=P('<b>Поступил:</b> '+option("hospital","в стационар - 1")+', '+option("day","в дневной стационар - 2"));
  h+=P('<b>Период нахождения в стационаре, дневном стационаре:</b> с '+admissionStamp(c)+' по '+fmtDate(Dend)+' время: '+hmToText(c.tDisch));
  const days=(Date.parse(localISO(Dend))-Date.parse(c.admissionDate))/86400000+1;
  h+=BL('Количество дней нахождения в медицинской организации:',days>0?String(days):BLANK);
  h+=P('<b>Исход госпитализации:</b> <u>выписан - 1</u>, в том числе в дневной стационар - 2, в стационар - 3.');
  h+=P('<b>Результат госпитализации:</b> выздоровление - 1, <u>улучшение - 2</u>, без перемен - 3, ухудшение - 4.');
  h+=P('<b>Форма оказания медицинской помощи:</b> <u>плановая - 1</u>, экстренная - 2');
  return h;
}
function admissionState(c,ops){
  return P('<b>СОСТОЯНИЕ ПРИ ПОСТУПЛЕНИИ:</b>')
       + BL('ЖАЛОБЫ:',esc(joinComplaints(ops)))
       + BL('АНАМНЕЗ ЗАБОЛЕВАНИЯ:',esc(morbi(c)))
       + anamLife(c)
       + P(esc(physShort(c,ops,"adm",false)))
       + BL('Локальный статус:',esc(c.localAll));
}
function dischargeState(c,ops){
  return P('<b>СОСТОЯНИЕ ПРИ ВЫПИСКЕ:</b>')
       + BL('Жалобы:','на умеренную боль в области проведенного хирургического вмешательства')
       + P(esc(physShort(c,ops,"disch",true)))
       + BL('Локальный статус:',esc(postopLocal(c,ops,c.overnight)));
}
function dischargeSignature(role,person,date,time){
  return P('<b>'+role+'</b>')
    +BL('ФИО:',esc(person?.name||FIO_BLANK))
    +BL('Должность:',esc(person?.position||BLANK))
    +BL('Специальность:',esc(person?.specialty||BLANK))
    +P('<b>подпись________________</b> Дата подписания: '+fmtDMY(date)+' Время подписания: '+esc(time||'__:__'));
}
function buildDischarges(c,ops){
  const D=c.dop, Dend=addDays(D,c.nights);
  const opLine=fmtDate(D)+' '+hmToText(c.opStart)+' — '+(c.opEnd?hmToText(c.opEnd):BLANK)
    +', протокол № '+esc(c.protocolNumber||BLANK)+'. '+esc(opNames(ops))+'. '+esc(c.A.type);
  let h=clinicHeader()+P('Дата: '+fmtDate(Dend));
  h+=PC('<b>ВЫПИСНОЙ ЭПИКРИЗ</b>');
  h+=PB();
  h+=stayLines(c,Dend);
  h+=BL('Дополнительные сведения о пациенте и госпитализации:',BLANK);
  h+=diagBlock(c,'ЗАКЛЮЧИТЕЛЬНЫЙ КЛИНИЧЕСКИЙ ДИАГНОЗ:',true);
  h+=PB();
  h+=admissionState(c,ops);
  h+=P('<b>ПРОВЕДЕННЫЕ ОБСЛЕДОВАНИЯ, ЛЕЧЕНИЕ, МЕДИЦИНСКАЯ РЕАБИЛИТАЦИЯ:</b>');
  h+=BL('ОСМОТРЫ ВРАЧЕЙ-СПЕЦИАЛИСТОВ, КОНСИЛИУМЫ ВРАЧЕЙ, ВРАЧЕБНЫЕ КОМИССИИ:',BLANK);
  h+=P('<b>РЕЗУЛЬТАТЫ МЕДИЦИНСКОГО ОБСЛЕДОВАНИЯ:</b>');
  h+=labsHtml(c);
  h+=BLmulti('ПРИМЕНЕНИЕ ЛЕКАРСТВЕННЫХ ПРЕПАРАТОВ (ВКЛЮЧАЯ ХИМИОТЕРАПИЮ, ВАКЦИНАЦИЮ), МЕДИЦИНСКИХ ИЗДЕЛИЙ, ЛЕЧЕБНОГО ПИТАНИЯ:',c.treatment||BLANK);
  h+=BL('Выявленные реакции, непереносимость (при наличии):',BLANK);
  h+=BL('ТРАНСФУЗИИ (ПЕРЕЛИВАНИЯ) ДОНОРСКОЙ КРОВИ И (ИЛИ) ЕЕ КОМПОНЕНТОВ:',BLANK);
  h+=BL('ОПЕРАТИВНЫЕ ВМЕШАТЕЛЬСТВА (ОПЕРАЦИИ), ВКЛЮЧАЯ СВЕДЕНИЯ ОБ АНЕСТЕЗИОЛОГИЧЕСКОМ ПОСОБИИ:',opLine);
  h+=BL('Результат операции:',esc(c.opResult||BLANK));
  h+=BL('Послеоперационные осложнения:',esc(c.postComplications||BLANK));
  h+=BL('МЕДИЦИНСКИЕ ВМЕШАТЕЛЬСТВА:','дата, время, наименование и результат: ________________. Реакции, непереносимость (при наличии): ________');
  h+=BL('ДОПОЛНИТЕЛЬНЫЕ СВЕДЕНИЯ:',BLANK);
  h+=PB();
  h+=dischargeState(c,ops);
  h+=BL('Трудоспособность при выписке:',esc(c.workAbility||BLANK));
  h+=BL('Листок нетрудоспособности (при наличии):',esc(c.sickLeaveStatus==="none"?"не оформлялся":c.sickLeaveStatus==="issued"
    ?c.sickLeave||"№ ________, период нетрудоспособности: ________________":BLANK));
  h+=PB();
  h+=P('<b>РЕКОМЕНДОВАНО:</b>');
  c.recLines.forEach(t=>h+=P(esc(t)));
  if(!c.recLines.length)h+=P(BLANK);
  h+=PB()+dischargeSignature("Лечащий врач",{name:c.doctor===BLANK?'':c.doctor,position:c.doctorPosition,specialty:c.specialty},Dend,c.tDisch);
  h+=PB()+dischargeSignature("Заведующий отделением",profile.departmentHead,Dend,c.tDisch);
  return [1,2].map(copy=>docShell("Выписной эпикриз",h,"discharge-"+copy,"discharge"));
}
