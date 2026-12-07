// @req FR-084 — declared handoff register: read-only preview, cancellation and actual commit.
// @spec ADR-035, NFR-008
const {test,expect}=require('@playwright/test')
const {loginAsOwner}=require('./e2e-auth')
async function arrange(page){await loginAsOwner(page);await page.getByRole('button',{name:/Open Business Business 01/}).click();await page.goto('/dependencies');await expect(page.getByRole('heading',{name:'Dependencies',exact:true})).toBeVisible()}
async function fill(page){await page.getByRole('button',{name:'สร้างความเชื่อมโยง',exact:true}).click();const dialog=page.getByRole('dialog',{name:'สร้างความเชื่อมโยง'});await dialog.getByLabel('ประเภทต้นทาง',{exact:true}).selectOption('GATE');await dialog.getByLabel('รหัสต้นทาง',{exact:true}).fill('GATE-DATA-ID');await dialog.getByLabel('ประเภทปลายทาง',{exact:true}).selectOption('GATE');await dialog.getByLabel('รหัสปลายทาง',{exact:true}).fill('GATE-REL-12');await dialog.getByLabel('รหัสโปรเจกต์ต้นทาง').fill('PRJ-B01-TRANSFORM');await dialog.getByLabel('รหัสโปรเจกต์ปลายทาง').fill('PRJ-B01-TRANSFORM');await dialog.getByLabel('ความสัมพันธ์',{exact:true}).selectOption('RELATES_TO');await dialog.getByLabel('สิ่งที่ส่งมอบ',{exact:true}).fill('Browser qualification handoff');return dialog}
test('mandatory handoff preview cancels without writing, then confirms and survives reload',async({page})=>{await arrange(page);const initialProject=await (await page.request.get('/api/resolve?type=PROJECT&code=PRJ-B01-TRANSFORM')).json();const beforeCancel=await (await page.request.get('/api/dependencies?projectId='+initialProject.id)).json();const first=await fill(page);await first.getByRole('button',{name:'ดูตัวอย่างการส่งมอบ',exact:true}).click();await expect(first.getByRole('button',{name:'ยืนยันการส่งมอบ',exact:true})).toBeVisible();await first.getByRole('button',{name:'ยกเลิก',exact:true}).click();expect(await (await page.request.get('/api/dependencies?projectId='+initialProject.id)).json()).toEqual(beforeCancel);const second=await fill(page);await second.getByRole('button',{name:'ดูตัวอย่างการส่งมอบ',exact:true}).click();const response=page.waitForResponse(r=>r.url().includes('/api/dependencies')&&r.request().method()==='POST'&&r.request().postDataJSON()?.plan?.expectedPreviewHash!==null);await second.getByRole('button',{name:'ยืนยันการส่งมอบ',exact:true}).click();const committed=await response;expect(committed.status()).toBe(200);expect((await committed.json()).committed).toBe(true);await expect(second).toBeHidden();await page.reload();await expect(page.getByText('ระบุสัญญาส่งมอบแล้ว',{exact:true}).first()).toBeVisible();const project=await (await page.request.get('/api/resolve?type=PROJECT&code=PRJ-B01-TRANSFORM')).json();const rows=await (await page.request.get('/api/dependencies?projectId='+project.id)).json();expect(rows.some(row=>row.source.code==='GATE-DATA-ID'&&row.target.code==='GATE-REL-12'&&row.dependencyType==='RELATES_TO'&&row.contractState==='DECLARED')).toBe(true);expect(rows.every(row=>!Object.hasOwn(row,'contractJson'))).toBe(true)
 // Existing edges derive their Project scopes; no hidden Project-code fields.
 await page.getByRole('button',{name:'แก้ไขสัญญา',exact:true}).last().click()
 const edit=page.getByRole('dialog',{name:'แก้ไขสัญญาส่งมอบ'})
 await expect(edit.getByLabel('รหัสโปรเจกต์ต้นทาง')).toHaveCount(0)
 await edit.getByLabel('สิ่งที่ส่งมอบ',{exact:true}).fill('Gate-qualified replacement')
 await edit.getByLabel('การยอมรับงาน',{exact:true}).selectOption('GATE')
 await edit.getByLabel('รหัสด่านตรวจที่ใช้ยอมรับงาน').fill('GATE-DATA-ID')
 await edit.getByRole('button',{name:'ดูตัวอย่างการส่งมอบ',exact:true}).click()
 await expect(edit.getByRole('button',{name:'ยืนยันการส่งมอบ',exact:true})).toBeVisible()
 await edit.getByRole('button',{name:'ยืนยันการส่งมอบ',exact:true}).click()
 await expect(edit).toBeHidden()
 const changed=(await (await page.request.get('/api/dependencies?projectId='+project.id)).json()).find(row=>row.source.code==='GATE-DATA-ID'&&row.target.code==='GATE-REL-12'&&row.dependencyType==='RELATES_TO')
 expect(changed.contractState).toBe('DECLARED')
 // A concurrent accepted edit invalidates the UI's current CAS preview.
 await page.getByRole('button',{name:'แก้ไขสัญญา',exact:true}).last().click()
 const stale=page.getByRole('dialog',{name:'แก้ไขสัญญาส่งมอบ'})
 await stale.getByLabel('สิ่งที่ส่งมอบ',{exact:true}).fill('Stale UI proposal')
 await stale.getByRole('button',{name:'ดูตัวอย่างการส่งมอบ',exact:true}).click()
 await expect(stale.getByRole('button',{name:'ยืนยันการส่งมอบ',exact:true})).toBeVisible()
 const plan={schemaVersion:'1.3',kind:'DEPENDENCY_REGISTER',projectIds:[project.id],trace:{correlationId:require('node:crypto').randomUUID(),idempotencyKey:require('node:crypto').randomUUID()},expectedPreviewHash:null,commands:[{op:'dependency.contract',id:changed.id,expectedDependencyHash:changed.expectedDependencyHash,contract:{version:1,deliverable:'Concurrent edit',acceptance:{kind:'MANUAL',satisfied:false}}}]}
 const dry=await page.request.post('/api/dependencies',{data:{plan}});expect(dry.status()).toBe(200)
 plan.expectedPreviewHash=(await dry.json()).previewHash
 const winner=await page.request.post('/api/dependencies',{data:{plan}});expect((await winner.json()).committed).toBe(true)
 await stale.getByRole('button',{name:'ยืนยันการส่งมอบ',exact:true}).click()
 await expect(stale.getByRole('alert')).toContainText(/เปลี่ยนแปลง|ล้าสมัย/)
 await stale.getByRole('button',{name:'ยกเลิก',exact:true}).click()
 await page.reload()
 await page.getByRole('button',{name:'ลบความเชื่อมโยง',exact:true}).last().click()
 const removal=page.getByRole('dialog',{name:'ลบความเชื่อมโยง'})
 await expect(removal.getByLabel('รหัสโปรเจกต์ต้นทาง')).toHaveCount(0)
 await removal.getByRole('button',{name:'ดูตัวอย่างการลบ',exact:true}).click()
 await expect(removal.getByRole('button',{name:'ยืนยันการลบ',exact:true})).toBeVisible()
 await removal.getByRole('button',{name:'ยืนยันการลบ',exact:true}).click()
 await expect(removal).toBeHidden()
 expect((await (await page.request.get('/api/dependencies?projectId='+project.id)).json()).some(row=>row.id===changed.id)).toBe(false)
})
