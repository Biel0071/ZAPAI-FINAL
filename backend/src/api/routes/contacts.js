const express = require('express');
const router = express.Router();
const { requireFeaturePermission } = require('../middleware/jwtAuth');
router.use(requireFeaturePermission('contacts'));
const contactsController = require('../controllers/contactsController');

// GET /api/contacts — list all contacts
router.get('/contacts', contactsController.listContacts);

// POST /api/contacts — create contact
router.post('/contacts', contactsController.createContact);

// PATCH /api/contacts/:id — update contact
router.patch('/contacts/:id', contactsController.updateContact);

// DELETE /api/contacts/:id — delete contact
router.delete('/contacts/:id', contactsController.deleteContact);

// POST /api/contacts/:phone/consent — record auditable opt-in/opt-out status
router.post('/contacts/:phone/consent', contactsController.updateMessagingConsent);
router.get('/contacts/:phone/consent', contactsController.getMessagingConsent);

// POST /api/contacts/import — bulk import
router.post('/contacts/import', contactsController.importContacts);

// GET /api/contacts/export — export contacts
router.get('/contacts/export', contactsController.exportContacts);

// GET /api/contacts/blocked — list blacklisted contacts
router.get('/contacts/blocked', contactsController.listBlocked);

// POST /api/contacts/:phone/block - block contact
router.post('/contacts/:phone/block', contactsController.blockContact);

// POST /api/contacts/:phone/unblock - unblock contact
router.post('/contacts/:phone/unblock', contactsController.unblockContact);

module.exports = router;
