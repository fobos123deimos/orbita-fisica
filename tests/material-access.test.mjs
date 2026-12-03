import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as model from '../dist/model.js';
import {gradeQuiz,renderQuizBody,renderQuizFeedback} from '../dist/research-view.js';
import {renderUnifiedTrail,findOriginalMaterial,originalMaterialAction,renderOriginalMaterial} from '../dist/trail-view.js';

const json=name=>JSON.parse(readFileSync(new URL('../dist/'+name+'.json',import.meta.url),'utf8'));
const research=json('research'),electromechanics=json('electromechanics'),curriculum=json('curriculum');
const upgraded=()=>model.applyUnifiedCurriculum(model.applyContentPack(model.applyContentPack(model.applyContentPack(json('seed'),electromechanics).state,research).state,json('books-summer')).state,curriculum).state;
const app=readFileSync(new URL('../dist/app.js',import.meta.url),'utf8').replace(/^import .*;\n/gm,'');
const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;

// Run the real app with storage and a minimal DOM: interactions remain read-only
// until the learner explicitly submits a result, and no checklist is reconstructed.
async function startApp(saved,hash='') {
 const elements=Object.fromEntries(['#app','#modal','#import-file','#toast'].map(key=>[key,{innerHTML:'',addEventListener(event,handler){if(event==='change')this.onChange=handler;},showModal(){this.open=true;},close(){this.open=false;},classList:{add(){},remove(){}}}]));
 const handlers={},location={hash,origin:'https://fobos123deimos.github.io',pathname:'/orbita-fisica/',search:''};
 let stored=JSON.stringify(saved),storageWrites=0;
 const env={...model,renderQuizBody,renderQuizFeedback,gradeQuiz,renderUnifiedTrail,findOriginalMaterial,originalMaterialAction,renderOriginalMaterial,
  FormData:class {constructor(form){this.form=form;} *[Symbol.iterator](){}},
  fetch:async url=>({json:async()=>json(url.replace(/^\.\//,'').split('.')[0])}),
  localStorage:{getItem:()=>stored,setItem:(_key,value)=>{stored=value;storageWrites++;}},
  document:{activeElement:null,querySelector:selector=>elements[selector]||null,querySelectorAll:()=>[],getElementById:()=>null,addEventListener:(event,handler)=>{handlers[event]=handler;}},
  location,history:{replaceState:(_state,_title,url)=>{location.hash=url.includes('#')?url.slice(url.indexOf('#')):'';}},
  window:{scrollTo(){},addEventListener(){}},
 };
 const boot=new AsyncFunction('env',`const {${Object.keys(env).join(',')}}=env;\n${app}\nreturn {state,materialCard,library,studyMaterial,routeTrail};`);
 const api=await boot(env);
 return {...api,elements,handlers,location,stored:()=>JSON.parse(stored),storageWrites:()=>storageWrites};
}

test('library and practice open original content after its task was deleted or relinked',async()=>{
 const saved=upgraded();
 saved.tasks=saved.tasks.filter(task=>!['task-quiz-base','task-lesson-base'].includes(task.id));
 saved.tasks.find(task=>task.id==='task-lab-controles').materialId='';
 const before=structuredClone(saved),app=await startApp(saved);
 for(const id of ['quiz-base','lesson-base','lab-controles']) {
  const material=app.state.materials.find(material=>material.id===id);
  assert.match(app.materialCard(material),new RegExp(`data-action="study-material" data-id="${id}"`));
  app.handlers.click({target:{closest:()=>({dataset:{action:'study-material',id}})},preventDefault(){}});
  assert.equal(app.elements['#modal'].open,true);
  const modal=app.elements['#modal'].innerHTML;
  if(id==='quiz-base') {
   assert.match(modal,/data-kind="research-quiz"/);
   assert.match(modal,/Corrigir respostas/);
  } else {
   assert.match(modal,/data-kind="study-material"/);
   assert.match(modal,/ut-content-details" open/);
   assert.doesNotMatch(modal,/type="submit"/);
   assert.match(modal,id==='lesson-base'?/Exemplo resolvido/:/Procedimento/);
  }
 }
 assert.match(app.library(true),/data-action="study-material" data-id="quiz-base"/);
 assert.deepEqual(app.state,before);
 assert.deepEqual(app.stored(),before);
});

test('deleting material suppresses access and cannot resurrect the stored content record',async()=>{
 const saved=upgraded();saved.materials=saved.materials.filter(material=>material.id!=='quiz-base');
 const app=await startApp(saved),before=app.elements['#modal'].innerHTML;
 app.studyMaterial('quiz-base');
 assert.equal(app.elements['#modal'].innerHTML,before);
 assert.equal(renderOriginalMaterial(app.state,research,'quiz-base',{}),'');
 assert(!app.state.materials.some(material=>material.id==='quiz-base'));
});

test('external material links and explicit trail deep links retain their destinations',async()=>{
 const saved=upgraded(),material=saved.materials.find(material=>material.id==='lesson-base');
 material.url='https://example.org/my-notes';
 const app=await startApp(saved,'#trilha/task-lesson-base');
 assert.match(app.materialCard(material),/href="https:\/\/example.org\/my-notes"/);
 assert.equal(originalMaterialAction(material,research),null);
 assert.equal(originalMaterialAction({...material,url:'https://fobos123deimos.github.io/orbita-fisica/#pesquisa-external'},research),null);
 assert.equal(app.location.hash,'#trilha/task-lesson-base');
 const legacy=await startApp(saved,'#pesquisa');assert.equal(legacy.location.hash,'#trilha');
});

// Exercise the real boot/import paths, including a legacy browser backup.
test('new books arrive once in existing browsers and imported backups without changing study records',async()=>{
 const legacy=model.applyUnifiedCurriculum(model.applyContentPack(model.applyContentPack(json('seed'),electromechanics).state,research).state,curriculum).state;
 legacy.tasks[0].done=true;legacy.tasks[0].notes='Minha demonstração';legacy.materials[0].notes='Minha edição';legacy.settings.startDate='2027-01-18';legacy.notes='Meu caderno';
 legacy.sessions.push({id:'summer-session',date:'2026-12-03',topic:'EDO',hours:1,total:2,correct:1,notes:'Estudo real'});
 const before=structuredClone(legacy),pack=json('books-summer'),app=await startApp(legacy);
 assert.equal(app.state.materials.length,before.materials.length+6);
 for(const key of ['tasks','settings','sessions','notes','deadlines'])assert.deepEqual(app.state[key],before[key]);
 assert.deepEqual(app.state.materials.slice(0,before.materials.length),before.materials);
 for(const material of pack.materials)assert(app.state.materials.some(item=>item.id===material.id));
 assert.match(app.library(),/href="\.\/preparacao-verao-2027\.html"/);
 const again=await startApp(app.stored());assert.deepEqual(again.state,app.state);
 const deleted=app.stored();deleted.materials=deleted.materials.filter(item=>item.id!=='book-monteiro-dinamicos-4');
 const afterDeletion=await startApp(deleted);assert(!afterDeletion.state.materials.some(item=>item.id==='book-monteiro-dinamicos-4'));
 const imported=structuredClone(before);imported.notes='Caderno vindo do backup';
 const importInput={files:[{size:1000,text:async()=>JSON.stringify(imported)}],value:'backup.json'};
 assert(app.elements['#import-file'].onChange);
 await app.elements['#import-file'].onChange({target:importInput});
 assert.match(app.elements['#modal'].innerHTML,/Revisar importação/);
 const form={id:'modal-form',dataset:{kind:'import'},[Symbol.iterator]:function*(){}};
 app.handlers.submit({target:form,preventDefault(){}});
 for(const material of pack.materials)assert(app.stored().materials.some(item=>item.id===material.id));
 for(const key of ['tasks','settings','sessions','notes','deadlines'])assert.deepEqual(app.stored()[key],imported[key]);
});


test('legacy algebra authors are corrected on boot and import without overwriting personal edits',async()=>{
 const saved=upgraded(),book=saved.materials.find(item=>item.id==='newbook0');
 book.author='Elon Lages Lima';book.notes='Minhas notas preservadas';book.status='Em uso';book.url='https://example.org/personal-book';
 const expected=structuredClone(saved);expected.materials.find(item=>item.id==='newbook0').author='Flávio Ulhoa Coelho; Mary Lilian Lourenço';
 const app=await startApp(saved);
 assert.deepEqual(app.state,expected);assert.deepEqual(app.stored(),expected);assert.equal(app.storageWrites(),1);
 const again=await startApp(app.stored());assert.equal(again.storageWrites(),0);assert.deepEqual(again.state,expected);
 const imported=structuredClone(saved);imported.notes='Importação antiga';
 await app.elements['#import-file'].onChange({target:{files:[{size:1000,text:async()=>JSON.stringify(imported)}],value:'backup.json'}});
 assert.match(app.elements['#modal'].innerHTML,/Revisar importação/);
 app.handlers.submit({target:{id:'modal-form',dataset:{kind:'import'}},preventDefault(){}});
 const expectedImport=structuredClone(imported);expectedImport.materials.find(item=>item.id==='newbook0').author='Flávio Ulhoa Coelho; Mary Lilian Lourenço';
 assert.deepEqual(app.stored(),expectedImport);
 for(const change of [{author:'Autor editado por mim'},{title:'Meu livro de Álgebra Linear'}]) {
  const custom=structuredClone(saved);Object.assign(custom.materials.find(item=>item.id==='newbook0'),change);
  const preserved=await startApp(custom);assert.deepEqual(preserved.state,custom);assert.equal(preserved.storageWrites(),0);
  await preserved.elements['#import-file'].onChange({target:{files:[{size:1000,text:async()=>JSON.stringify(custom)}],value:'custom.json'}});
  preserved.handlers.submit({target:{id:'modal-form',dataset:{kind:'import'}},preventDefault(){}});
  assert.deepEqual(preserved.stored(),custom);
 }
});
