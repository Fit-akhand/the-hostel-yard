import express from 'express'
import { protect } from '../middlewares/authMiddleware.js'
import { validate, validateParams, validateQuery } from '../middlewares/validateMiddleware.js'
import * as v from '../validators/employeeValidator.js'
import * as c from '../controllers/employeeController.js'
import * as papers from '../services/employeePapersService.js'
import { kycUpload } from '../middlewares/kycUpload.js'
import { sendKycFile } from '../services/kycStorage.js'
import { handle } from '../utils/http.js'

export const employeeRouter = express.Router()
employeeRouter.use(protect)
employeeRouter.get('/', validateQuery(v.employeeListQuerySchema), c.listEmployees)
employeeRouter.post('/', validate(v.createEmployeeSchema), c.createEmployee)
employeeRouter.get('/:id', validateParams(v.idParamSchema), c.getEmployee)
employeeRouter.put('/:id', validateParams(v.idParamSchema), validate(v.updateEmployeeSchema), c.updateEmployee)
employeeRouter.patch('/:id/status', validateParams(v.idParamSchema), validate(v.employeeStatusSchema), c.setEmployeeStatus)

// Photo and documents. Files go out only after the person asking is checked.
const one = validateParams(v.idParamSchema)
const paper = validateParams(v.documentParamSchema)
const file = (get) => async (req, res, next) => { try { await sendKycFile(res, await get({ user: req.user, employeeId: req.params.id, documentId: req.params.documentId })) } catch (error) { next(error) } }
employeeRouter.get('/:id/photo', one, file(papers.getPhoto))
employeeRouter.post('/:id/photo', one, kycUpload, handle((req) => papers.setPhoto({ user: req.user, employeeId: req.params.id, file: req.file }), { message: 'Photo saved.' }))
employeeRouter.delete('/:id/photo', one, handle((req) => papers.removePhoto({ user: req.user, employeeId: req.params.id }), { message: 'Photo removed.' }))
employeeRouter.post('/:id/documents', one, kycUpload, validate(v.documentBodySchema), handle((req) => papers.addDocument({ user: req.user, employeeId: req.params.id, file: req.file, ...req.body }), { status: 201, message: 'Document saved.' }))
employeeRouter.get('/:id/documents/:documentId', paper, file(papers.getDocument))
employeeRouter.delete('/:id/documents/:documentId', paper, handle((req) => papers.removeDocument({ user: req.user, employeeId: req.params.id, documentId: req.params.documentId }), { message: 'Document removed.' }))

export const attendanceRouter = express.Router()
attendanceRouter.use(protect)
attendanceRouter.get('/', validateQuery(v.attendanceSheetQuerySchema), c.getAttendanceSheet)
attendanceRouter.put('/', validate(v.saveAttendanceSchema), c.saveAttendance)
attendanceRouter.get('/register', validateQuery(v.attendanceRegisterQuerySchema), c.getAttendanceRegister)
attendanceRouter.get('/month', validateQuery(v.monthAttendanceQuerySchema), c.getMonthAttendance)

export const payrollRouter = express.Router()
payrollRouter.use(protect)
payrollRouter.get('/', validateQuery(v.payrollListQuerySchema), c.listPayroll)
payrollRouter.post('/generate', validate(v.generatePayrollSchema), c.generatePayroll)
payrollRouter.get('/due', validateQuery(v.salariesDueQuerySchema), c.getSalariesDue)
payrollRouter.get('/adjustments', validateQuery(v.adjustmentListQuerySchema), c.listAdjustments)
payrollRouter.post('/adjustments', validate(v.createAdjustmentSchema), c.createAdjustment)
payrollRouter.delete('/adjustments/:id', validateParams(v.idParamSchema), c.deleteAdjustment)
payrollRouter.get('/:id', validateParams(v.idParamSchema), c.getPayroll)
payrollRouter.post('/:id/pay', validateParams(v.idParamSchema), validate(v.payPayrollSchema), c.payPayroll)
