// What's New (Alex, 4 Dec 2026: "in Settings, What's New as we have it in RoarMe, and as soon as it updates it says what
// changed; make it exactly as we do in RoarMe"). NEWS is newest first, one entry per release, its id the version.
// After an update the newest entry shows once in a small window (localStorage roarmail-news-seen); Settings > What's New
// lists every release. Every change people will notice adds a line to the release it goes out in, in English and Greek,
// in its section (everywhere, only on a Mac, only on Windows), before the release is built.
import { useEffect, useState } from 'react'
import { lang, t } from './i18n'
import { useEscape } from './escape'
import { Icon } from './components/Icon'

type Where = 'all' | 'mac' | 'win'
type Item = { en: string; el: string }
type Release = { id: string; date: string; sections: { where: Where; items: Item[] }[] }

export const NEWS: Release[] = [
  {
    id: '1.0.22',
    date: '2026-12-29',
    sections: [
      { where: 'all', items: [
        { en: 'The shared spam list counts people: signed in with your Roar Account, what you block counts once, on however many computers. It still sends only a fingerprint, never the address or your mail.', el: 'Η κοινή λίστα spam μετράει ανθρώπους: συνδεδεμένος με το Roar Account σου, ό,τι μπλοκάρεις μετράει μία φορά, σε όσους υπολογιστές κι αν έχεις. Στέλνεται πάντα μόνο ένα αποτύπωμα, ποτέ η διεύθυνση ή τα mail σου.' },
      ] },
    ],
  },
  {
    id: '1.0.21',
    date: '2026-12-28',
    sections: [
      { where: 'all', items: [
        { en: 'New mail that did not show until you opened another folder or restarted RoarMail now shows at once.', el: 'Νέα mail που δεν φαίνονταν μέχρι να ανοίξεις άλλο φάκελο ή να ξανανοίξεις το RoarMail εμφανίζονται πια αμέσως.' },
        { en: 'The files of a forward, or of a draft you open again, stay with it even if RoarMail closes before it is sent.', el: 'Τα αρχεία μιας προώθησης, ή ενός πρόχειρου που ξανανοίγεις, μένουν μαζί του ακόμα κι αν το RoarMail κλείσει πριν σταλεί.' },
        { en: 'If the server refuses one of the addresses, RoarMail tells you which.', el: 'Αν ο server αρνηθεί μία από τις διευθύνσεις, το RoarMail σου λέει ποια.' },
        { en: 'With images blocked, Reply and Forward give nothing away to the sender either.', el: 'Με τις εικόνες μπλοκαρισμένες, ούτε η Απάντηση και η Προώθηση δίνουν κάτι στον αποστολέα.' },
        { en: 'The signature of each account stays as you chose it after a sync.', el: 'Η υπογραφή κάθε λογαριασμού μένει όπως τη διάλεξες μετά από συγχρονισμό.' },
        { en: 'In a narrow window a click on a mail opens it, and titles are whole.', el: 'Σε στενό παράθυρο το κλικ σε ένα mail το ανοίγει, και οι τίτλοι φαίνονται ολόκληροι.' },
        { en: 'Waiting for you: a small card over the Inbox with invitations to answer, people who ask you something and questions of yours left without a reply. Settings > General turns it off.', el: 'Σε περιμένουν: μια μικρή κάρτα πάνω από τα εισερχόμενα με προσκλήσεις που θέλουν απάντηση, όποιον σου ζητάει κάτι και ερωτήσεις σου που έμειναν αναπάντητες. Κλείνει από τις Ρυθμίσεις > Γενικά.' },
        { en: 'Recently seen: the last ten conversations you opened, under All accounts.', el: 'Είδα πρόσφατα: οι δέκα τελευταίες συνομιλίες που άνοιξες, στους Όλους τους λογαριασμούς.' },
        { en: 'Narrow window: the folders step aside and open from their own button at the left.', el: 'Στενό παράθυρο: οι φάκελοι κάνουν στην άκρη και ανοίγουν από το δικό τους κουμπί αριστερά.' },
        { en: 'Delete can always be taken back: an account with no Trash folder gets one.', el: 'Η Διαγραφή παίρνεται πάντα πίσω: λογαριασμός χωρίς Κάδο αποκτά έναν.' },
        { en: 'If the file your mail is kept in is ever damaged, Repair starts a new one with your accounts, settings and drafts.', el: 'Αν χαλάσει ποτέ το αρχείο με τα mail σου, η Επιδιόρθωση φτιάχνει καινούριο με τους λογαριασμούς, τις ρυθμίσεις και τα πρόχειρά σου.' },
        { en: 'Sync never changes the mail server of an account you already have here.', el: 'Ο συγχρονισμός δεν αλλάζει ποτέ τον mail server λογαριασμού που έχεις ήδη εδώ.' },
      ] },
    ],
  },
  {
    id: '1.0.20',
    date: '2026-12-27',
    sections: [
      { where: 'all', items: [
        { en: 'RoarTransfer links can stay 7 days too, for files up to 1 GB.', el: 'Οι σύνδεσμοι RoarTransfer μένουν και 7 μέρες, για αρχεία έως 1 GB.' },
        { en: 'With RoarTransfer Pro, one mail sends up to 200 GB, and with a yearly plan its link stays 30 days or 3 months.', el: 'Με RoarTransfer Pro, ένα mail στέλνει έως 200 GB, και με ετήσιο πλάνο ο σύνδεσμος μένει 30 μέρες ή 3 μήνες.' },
      ] },
    ],
  },
  {
    id: '1.0.19',
    date: '2026-12-26',
    sections: [
      { where: 'all', items: [
        { en: 'New mail shows sooner: a check that fails is tried again at once, and a connection that died is replaced.', el: 'Τα νέα mail εμφανίζονται πιο γρήγορα: ένας έλεγχος που αποτυγχάνει ξαναγίνεται αμέσως και μια σύνδεση που χάθηκε αντικαθίσταται.' },
        { en: 'RoarMail looks for new mail the moment you bring it to the front.', el: 'Το RoarMail ψάχνει για νέα mail μόλις το φέρεις μπροστά.' },
      ] },
      { where: 'mac', items: [
        { en: 'The Mac no longer slows RoarMail down while it is behind other windows.', el: 'Το Mac δεν επιβραδύνει πια το RoarMail όταν είναι πίσω από άλλα παράθυρα.' },
      ] },
    ],
  },
  {
    id: '1.0.18',
    date: '2026-12-26',
    sections: [
      { where: 'all', items: [
        { en: 'A bigger envelope on RoarMail\'s icon, as big as RoarMe\'s bubble.', el: 'Μεγαλύτερος φάκελος στο εικονίδιο του RoarMail, όσο το bubble του RoarMe.' },
      ] },
      { where: 'mac', items: [
        { en: 'In the Dock the icon is as big as RoarMe\'s.', el: 'Στο Dock το εικονίδιο έχει το ίδιο μέγεθος με του RoarMe.' },
      ] },
    ],
  },
  {
    id: '1.0.17',
    date: '2026-12-24',
    sections: [
      { where: 'all', items: [
        { en: 'The small arrow under a mail\'s head now shows everyone it went to, To and Cc, each with their full address.', el: 'Το βελάκι κάτω από την κεφαλή ενός mail δείχνει πια όλους τους παραλήπτες, Προς και Κοιν., με ολόκληρη τη διεύθυνσή τους.' },
      ] },
    ],
  },
  {
    id: '1.0.16',
    date: '2026-12-22',
    sections: [
      { where: 'all', items: [
        { en: '⌘K (Ctrl+K on Windows) goes anywhere: a folder, a person, a setting, or the search of your mail.', el: 'Το ⌘K (Ctrl+K στα Windows) σε πάει παντού: φάκελο, άτομο, ρύθμιση ή αναζήτηση στα mail σου.' },
        { en: 'The search takes filters: from:, has:file, is:unread, before:October. They are also buttons under the search.', el: 'Η αναζήτηση παίρνει φίλτρα: από:, έχει:αρχείο, είναι:αδιάβαστο, πριν:Οκτώβριο. Τα βρίσκεις και σαν κουμπιά κάτω από την αναζήτηση.' },
        { en: 'If you write about an attachment and there is no file, RoarMail asks before it goes.', el: 'Αν γράφεις για συνημμένο και δεν υπάρχει αρχείο, το RoarMail ρωτάει πριν φύγει.' },
        { en: 'It also asks when a new address is one letter away from someone you know.', el: 'Ρωτάει και όταν μια νέα διεύθυνση διαφέρει ένα γράμμα από κάποιον που ξέρεις.' },
        { en: 'The ✦ beside a conversation\'s subject tells it in a few lines. Only when you press it, and it asks you the first time.', el: 'Το ✦ δίπλα στο θέμα μιας συνομιλίας σου τη λέει σε λίγες γραμμές. Μόνο όταν το πατάς, και την πρώτη φορά σε ρωτάει.' },
        { en: 'Settings have a search of their own.', el: 'Οι Ρυθμίσεις έχουν δική τους αναζήτηση.' },
        { en: 'A conversation is one card from the subject to the open mail, and small grey words by day are easier to read.', el: 'Η συνομιλία είναι μία κάρτα, από το θέμα ως το ανοιχτό mail, και τα μικρά γκρι γράμματα τη μέρα διαβάζονται πιο εύκολα.' },
        { en: 'Moving with Tab shows where you are, and reaches the mails in the list.', el: 'Με το Tab βλέπεις πού βρίσκεσαι, και φτάνει και στα mail της λίστας.' },
        { en: 'The list and the search are read on the side, so the window does not wait for them.', el: 'Η λίστα και η αναζήτηση διαβάζονται στο πλάι, και το παράθυρο δεν τις περιμένει.' },
      ] },
      { where: 'mac', items: [
        { en: 'Settings > Privacy tells you whether this Mac\'s disk is locked with FileVault.', el: 'Οι Ρυθμίσεις > Απόρρητο σου λένε αν ο δίσκος του Mac είναι κλειδωμένος με FileVault.' },
        { en: 'An update is installed only when it carries our own signature.', el: 'Μια ενημέρωση μπαίνει μόνο αν έχει τη δική μας υπογραφή.' },
      ] },
    ],
  },
  {
    id: '1.0.15',
    date: '2026-12-22',
    sections: [
      { where: 'all', items: [
        { en: 'At night plain mail is read light on dark. The small sun on its corner shows it as it was sent. Settings > Fonts turns it off.', el: 'Τη νύχτα τα απλά mail διαβάζονται με ανοιχτά γράμματα σε σκούρο φόντο. Ο μικρός ήλιος στη γωνία δείχνει το mail όπως το έστειλαν. Κλείνει από Ρυθμίσεις > Γραμματοσειρές.' },
        { en: 'A mail never leaves without a file you gave it: if the file was moved or deleted, it stops and tells you which one.', el: 'Κανένα mail δεν φεύγει χωρίς το αρχείο που του έβαλες: αν το αρχείο μετακινήθηκε ή σβήστηκε, σταματάει και σου λέει ποιο.' },
        { en: 'Drafts keep their Bcc.', el: 'Τα πρόχειρα κρατούν το Bcc τους.' },
        { en: 'What you delete or unblock on one computer (rules, signatures, templates, senders) stays deleted on the other too.', el: 'Ό,τι σβήνεις ή ξεμπλοκάρεις στον έναν υπολογιστή (κανόνες, υπογραφές, πρότυπα, αποστολείς) μένει σβησμένο και στον άλλο.' },
        { en: 'The keys (E, R, S and the rest) work with a Greek keyboard too, and after a click inside a mail.', el: 'Τα πλήκτρα (E, R, S και τα υπόλοιπα) δουλεύουν και με ελληνικό πληκτρολόγιο, και αφού κάνεις κλικ μέσα στο mail.' },
        { en: 'The mail\'s head stays on one line in any window. In a narrow one the less used buttons are under the three dots.', el: 'Η κεφαλή του mail μένει σε μία γραμμή σε κάθε παράθυρο. Στο στενό, τα κουμπιά που χρησιμοποιείς λιγότερο είναι στις τρεις τελείες.' },
        { en: 'The quick buttons over a mail in the list are solid.', el: 'Τα γρήγορα κουμπιά πάνω από ένα mail της λίστας είναι συμπαγή.' },
      ] },
    ],
  },
  {
    id: '1.0.14',
    date: '2026-12-12',
    sections: [
      { where: 'all', items: [
        { en: 'The filter bar\'s menus (the day, the sort) stand solid over the list, with nothing showing through.', el: 'Τα μενού της μπάρας των φίλτρων (μέρα, ταξινόμηση) στέκονται συμπαγή πάνω από τη λίστα, χωρίς να φαίνεται τίποτα από πίσω.' },
      ] },
    ],
  },
  {
    id: '1.0.13',
    date: '2026-12-12',
    sections: [
      { where: 'all', items: [
        { en: 'A mail no longer shows the sender\'s picture: the name stands alone, a little larger.', el: 'Το mail δεν δείχνει πια την εικόνα του αποστολέα: μένει μόνο το όνομα, λίγο μεγαλύτερο.' },
      ] },
    ],
  },
  {
    id: '1.0.12',
    date: '2026-12-12',
    sections: [
      { where: 'all', items: [
        { en: 'With the head made bigger, the capsule of a mail\'s buttons stays at its usual size.', el: 'Όταν μεγαλώνει η κεφαλή, η κάψουλα με τα κουμπιά του mail μένει στο κανονικό της μέγεθος.' },
      ] },
    ],
  },
  {
    id: '1.0.11',
    date: '2026-12-12',
    sections: [
      { where: 'all', items: [
        { en: 'The arrow under a mail\'s head now makes only the head bigger: the mail itself stays at the size its sender gave it.', el: 'Το βελάκι κάτω από την κεφαλή μεγαλώνει πλέον μόνο την κεφαλή: το ίδιο το mail μένει στο μέγεθος που το έστειλε ο αποστολέας.' },
      ] },
    ],
  },
  {
    id: '1.0.10',
    date: '2026-12-12',
    sections: [
      { where: 'all', items: [
        { en: 'A mail\'s head on one line: the name, the addresses beside it, the date at the right.', el: 'Η κεφαλή του mail σε μία γραμμή: το όνομα, δίπλα τα mail, η ημερομηνία δεξιά.' },
        { en: 'The small arrow under a mail\'s head makes the head and the mail half as big again, for easier reading. Press it again to go back.', el: 'Το βελάκι κάτω από την κεφαλή μεγαλώνει την κεφαλή και το mail κατά 50%, για πιο άνετο διάβασμα. Πάτα το ξανά για να γυρίσει.' },
        { en: 'In the list, each mail\'s account shows as a thin ring of its colour round the picture.', el: 'Στη λίστα, ο λογαριασμός κάθε mail φαίνεται ως λεπτό δαχτυλίδι στο χρώμα του γύρω από τη φωτογραφία.' },
        { en: 'A trash in the filter bar: faint with nothing chosen, deletes what you pick. New installs start both bars in a tidy order.', el: 'Κάδος στη μπάρα των φίλτρων: αχνός όταν δεν έχεις διαλέξει κάτι, σβήνει ό,τι διαλέξεις. Οι νέες εγκαταστάσεις ξεκινούν τις δύο μπάρες με τακτοποιημένη σειρά.' },
        { en: 'A new message\'s window has one clean rounded corner.', el: 'Το παράθυρο του νέου μηνύματος έχει μία καθαρή στρογγυλή γωνία.' },
      ] },
    ],
  },
  {
    id: '1.0.9',
    date: '2026-12-12',
    sections: [
      { where: 'all', items: [
        { en: 'Put the buttons of the filter bar and of a mail\'s bar in your own order: right-click the bar or hold a button, they tremble, drag them where you want. Esc or a click outside ends it.', el: 'Βάλε τα κουμπιά της μπάρας των φίλτρων και της μπάρας του mail με τη σειρά που θέλεις: δεξί κλικ στη μπάρα ή κράτα ένα κουμπί, αρχίζουν να τρέμουν, σύρε τα όπου θέλεις. Esc ή κλικ έξω για τέλος.' },
      ] },
    ],
  },
  {
    id: '1.0.8',
    date: '2026-12-12',
    sections: [
      { where: 'all', items: [
        { en: 'More room around the search card and the mail\'s head card: the same space above and at their sides, the same height, the line between their rows level.', el: 'Περισσότερος αέρας γύρω από την κάρτα της αναζήτησης και την κάρτα του mail: ίδιο κενό πάνω και στα πλάγια, ίδιο ύψος, η γραμμούλα τους στο ίδιο ύψος.' },
        { en: 'Larger filter signs; the mails in the list and the mail you read line up with the cards over them.', el: 'Μεγαλύτερα εικονίδια φίλτρων· τα mail της λίστας και το mail που διαβάζεις στοιχίζονται με τις κάρτες από πάνω τους.' },
      ] },
    ],
  },
  {
    id: '1.0.7',
    date: '2026-12-12',
    sections: [
      { where: 'all', items: [
        { en: 'A mail opens with one card on top: the subject in the middle, a fine line, then the sender and one bar with every action. It lines up with the search card beside it.', el: 'Το mail ανοίγει με μία κάρτα πάνω: το θέμα στο κέντρο, μια λεπτή γραμμή, και από κάτω ο αποστολέας με μία μπάρα για όλα τα κουμπιά. Ευθυγραμμίζεται με την κάρτα της αναζήτησης δίπλα.' },
        { en: 'The bar over a mail is gone; print and PDF are buttons, the sender\'s card, all their mail, a rule and .eml are under ⋯.', el: 'Η μπάρα πάνω από το mail έφυγε· εκτύπωση και PDF είναι κουμπιά, η κάρτα του αποστολέα, όλα του τα mail, ο κανόνας και το .eml είναι στις ⋯.' },
        { en: 'The window fades in as it comes back from the Dock, and away as it goes.', el: 'Το παράθυρο εμφανίζεται απαλά όταν γυρίζει από το Dock, και σβήνει όταν φεύγει.' },
      ] },
    ],
  },
  {
    id: '1.0.6',
    date: '2026-12-12',
    sections: [
      { where: 'all', items: [
        { en: 'Dragging the line between mails is smooth: the list follows your hand and settles gently.', el: 'Το σύρσιμο ανάμεσα στα mail είναι ομαλό: η λίστα ακολουθεί το χέρι σου και κάθεται απαλά.' },
        { en: 'The search card comes alive: a soft glow while you search, filters that lift and pop. No words inside the search.', el: 'Η κάρτα της αναζήτησης ζωντανεύει: απαλό φως όσο ψάχνεις, φίλτρα που ανασηκώνονται. Χωρίς γράμματα μέσα στο search.' },
        { en: 'A mail opens with its subject centred over one card: the sender, the time and every action in one capsule.', el: 'Το mail ανοίγει με το θέμα στο κέντρο και από κάτω μία κάρτα: αποστολέας, ώρα και όλα τα κουμπιά σε μία κάψουλα.' },
        { en: 'A forward\'s head is one quiet line, "Forwarded from … · date", that opens when you tap it.', el: 'Η κεφαλίδα ενός προωθημένου είναι μία ήσυχη γραμμή, «Προωθημένο από … · ημερομηνία», που ανοίγει με ένα πάτημα.' },
        { en: 'Attachments stand in one row of small glass tiles, coloured by kind.', el: 'Τα συνημμένα στέκονται σε μία γραμμή από μικρά γυάλινα κουτάκια, με χρώμα ανά είδος.' },
        { en: 'No hints pop up over the handles you drag.', el: 'Δεν βγαίνουν πια γραμματάκια πάνω από τις λαβές που σέρνεις.' },
      ] },
    ],
  },
  {
    id: '1.0.5',
    date: '2026-12-12',
    sections: [
      { where: 'all', items: [
        { en: 'Drag the line between two mails: up the list closes in, until only the senders show; down it opens up. The letters stay the same size.', el: 'Σύρε τη γραμμή ανάμεσα σε δύο mail: προς τα πάνω η λίστα μαζεύει, ώσπου να μείνουν μόνο οι αποστολείς· προς τα κάτω ανοίγει. Τα γράμματα μένουν ίδια.' },
        { en: 'Settings > Appearance > Space between mails: the same as a slider, in place of Spacing.', el: 'Ρυθμίσεις > Εμφάνιση > Κενό ανάμεσα στα mail: το ίδιο σε slider, στη θέση της Πυκνότητας.' },
        { en: 'Over the list, the search, New and the filters stand together in one card, in every theme.', el: 'Πάνω από τη λίστα, η αναζήτηση, το New και τα φίλτρα είναι μαζί σε μία κάρτα, σε όλα τα θέματα.' },
        { en: 'Delete on several picked mails asks first, and Select All stays where it was.', el: 'Η διαγραφή πολλών επιλεγμένων mail ρωτάει πρώτα, και το Επιλογή όλων μένει στη θέση του.' },
        { en: 'The accounts bar is resized from the gap beside it.', el: 'Η μπάρα των λογαριασμών αλλάζει μέγεθος από το κενό δίπλα της.' },
      ] },
    ],
  },
  {
    id: '1.0.4',
    date: '2026-12-11',
    sections: [
      { where: 'all', items: [
        { en: 'The signature goes under what you write, above the mail you reply to, whenever you add it.', el: 'Η υπογραφή μπαίνει κάτω από ό,τι γράφεις, πάνω από το mail στο οποίο απαντάς, όποτε κι αν την προσθέσεις.' },
        { en: 'The accounts bar has three sizes: small, normal and with names. Its last button steps through them, or drag its right edge.', el: 'Η μπάρα των λογαριασμών έχει τρία μεγέθη: μικρή, κανονική και με ονόματα. Το τελευταίο της κουμπί τα αλλάζει, ή σύρε τη δεξιά της άκρη.' },
        { en: 'Aura: no title over the list; the search on top, round quiet buttons under it and New as a plus. No coloured glow.', el: 'Aura: χωρίς τίτλο πάνω από τη λίστα· η αναζήτηση από πάνω, ήσυχα στρογγυλά κουμπιά από κάτω και το New σαν +. Χωρίς χρωματιστό glow.' },
      ] },
    ],
  },
  {
    id: '1.0.3',
    date: '2026-12-08',
    sections: [
      { where: 'all', items: [
        { en: 'In a reply, the earlier conversation it carries folds under a small ••• under the words. Click it to see it, again to fold it.', el: 'Σε μια απάντηση, η προηγούμενη συζήτηση που κουβαλάει μαζεύεται κάτω από ένα μικρό ••• κάτω από το κείμενο. Πάτα το για να τη δεις, ξανά για να μαζευτεί.' },
        { en: 'Each message has Delete, Reply, Reply All and Forward on the line under its head.', el: 'Κάθε μήνυμα έχει Διαγραφή, Απάντηση, Απάντηση σε όλους και Προώθηση στη γραμμή κάτω από την κεφαλίδα του.' },
        { en: 'Vault is gone: the old mail kept in pCloud is read and managed in TML Hub, Mail Archive.', el: 'Το Vault έφυγε: το παλιό mail στο pCloud το διαβάζεις και το διαχειρίζεσαι στο TML Hub, Mail Archive.' },
      ] },
    ],
  },
  {
    id: '1.0.2',
    date: '2026-12-08',
    sections: [
      { where: 'all', items: [
        { en: 'Vault: your old mail, kept in your pCloud, in a window of its own (the gold button in the left column). Every folder as it was on the server, with its subfolders, the years as a timeline, the mails by month, search, and the attachments a click away.', el: 'Vault: το παλιό σου mail, φυλαγμένο στο pCloud σου, σε δικό του παράθυρο (το χρυσό κουμπί στην αριστερή στήλη). Κάθε φάκελος όπως ήταν στον server, με τους υποφακέλους του, οι χρονιές σε χρονογραμμή, τα mail ανά μήνα, αναζήτηση, και τα συνημμένα με ένα κλικ.' },
      ] },
    ],
  },
  {
    id: '1.0.1',
    date: '2026-12-04',
    sections: [
      { where: 'all', items: [
        { en: 'No ring round what you choose: a field, a menu or a line you write in keeps only the cursor, everywhere in the app.', el: 'Κανένα περίγραμμα γύρω από ό,τι επιλέγεις: ένα πεδίο, ένα μενού ή μια γραμμή που γράφεις κρατά μόνο τον κέρσορα, σε όλη την εφαρμογή.' },
        { en: 'A new message lines up: the same margin left and right on every line, and the signature list with more room inside.', el: 'Το νέο μήνυμα ευθυγραμμισμένο: το ίδιο περιθώριο αριστερά και δεξιά σε κάθε γραμμή, και η λίστα της υπογραφής με περισσότερο χώρο μέσα.' },
        { en: 'Format bar: bigger signs, twenty text sizes from 8 to 72, and the Font menu shows the font you write in and opens on it.', el: 'Μπάρα μορφοποίησης: μεγαλύτερα εικονίδια, είκοσι μεγέθη γραμμάτων από 8 ως 72, και το μενού Font δείχνει τη γραμματοσειρά που γράφεις και ανοίγει πάνω της.' },
        { en: 'The tools at the top of a new message without a shadow.', el: 'Τα εργαλεία στην κορυφή του νέου μηνύματος χωρίς σκιά.' },
      ] },
    ],
  },
  {
    id: '1.0.0',
    date: '2026-12-04',
    sections: [
      { where: 'all', items: [
        { en: 'RoarMail 1.0: out of beta.', el: 'RoarMail 1.0: τέλος το beta.' },
        { en: "What's New: after every update a small window tells you what changed, once. Every update is in Settings > What's New.", el: 'Τι νέο υπάρχει: μετά από κάθε ενημέρωση ένα μικρό παράθυρο σου λέει τι άλλαξε, μία φορά. Όλες οι ενημερώσεις είναι στις Ρυθμίσεις > Τι νέο υπάρχει.' },
        { en: 'Two new themes: Liquid, all in glass, and Aura, dark glass with a magenta and blue light behind the search, New and every window. Settings > Appearance > Theme.', el: 'Δύο νέα θέματα: το Liquid, όλο γυαλί, και το Aura, σκούρο γυαλί με ροζ και μπλε φως πίσω από την αναζήτηση, το New και κάθε παράθυρο. Ρυθμίσεις > Εμφάνιση > Θέμα.' },
        { en: "Not spam: right-click a mail in Junk and it goes back to the Inbox, and that sender's mail arrives there from now on.", el: 'Δεν είναι ανεπιθύμητο: δεξί κλικ σε ένα mail στα Ανεπιθύμητα και γυρίζει στα Εισερχόμενα, και ό,τι στέλνει αυτός ο αποστολέας έρχεται πλέον εκεί.' },
        { en: 'Ten more fonts, all with Greek: Roboto, Open Sans, Noto Sans, Fira Sans, IBM Plex Sans, Ubuntu, Commissioner, Source Sans 3, Comfortaa and Noto Serif. Settings > Appearance > Fonts.', el: 'Δέκα ακόμα γραμματοσειρές, όλες με ελληνικά: Roboto, Open Sans, Noto Sans, Fira Sans, IBM Plex Sans, Ubuntu, Commissioner, Source Sans 3, Comfortaa και Noto Serif. Ρυθμίσεις > Εμφάνιση > Γραμματοσειρές.' },
        { en: 'Room inside every box: words no longer touch the edge of a field, and the arrows of the drop-downs sit further in.', el: 'Αέρας μέσα σε κάθε πλαίσιο: τα κείμενα δεν ακουμπούν πια την άκρη των πεδίων και τα βελάκια στα drop-down στέκονται πιο μέσα.' },
        { en: 'A new message where you want it: in a window of its own, or in the reading pane on the right, where it slides in from the list and slides back out after Send. Settings > Mail > Sending > New message.', el: 'Το νέο μήνυμα όπου το θες: σε δικό του παράθυρο ή στο δεξί πλαίσιο, όπου μπαίνει γλιστρώντας από τη λίστα και φεύγει ξανά μετά το Send. Ρυθμίσεις > Mail > Αποστολή > Νέο μήνυμα.' },
        { en: 'A fresher new message: slim lines for From, To, Cc, Bcc and Subject, quiet pills for signature and priority, and the format bar as one thin capsule.', el: 'Πιο φρέσκο νέο μήνυμα: λεπτές γραμμές για From, To, Cc, Bcc και Θέμα, διακριτικά κουμπάκια για υπογραφή και προτεραιότητα, και η γραμμή μορφοποίησης σε μία λεπτή κάψουλα.' },
        { en: 'Contacts from the +: at the end of To, a + opens your contacts by group, with search; a click adds the person.', el: 'Επαφές από το +: στο τέλος του To, ένα + ανοίγει τις επαφές σου ανά ομάδα, με αναζήτηση· ένα κλικ προσθέτει τον άνθρωπο.' },
        { en: 'Header fields: the button beside the paperclip shows or hides Cc, Bcc, Reply-To and Priority, and remembers your choice.', el: 'Πεδία: το κουμπί δίπλα στον συνδετήρα δείχνει ή κρύβει Cc, Bcc, Reply-To και Προτεραιότητα, και θυμάται την επιλογή σου.' },
        { en: 'Reply, Reply All and Forward on every message of a conversation.', el: 'Reply, Reply All και Forward σε κάθε μήνυμα μιας συζήτησης.' },
        { en: 'The window of a new message comes in and goes out with a soft motion.', el: 'Το παράθυρο του νέου μηνύματος ανοίγει και κλείνει με απαλή κίνηση.' },
        { en: 'Settings, easier: the pages in groups (You, Mail, App), a line under every title saying what is on it, and Notifications and Sending on pages of their own.', el: 'Ρυθμίσεις, πιο εύκολες: οι σελίδες σε ομάδες (Εσύ, Mail, Εφαρμογή), μια γραμμή κάτω από κάθε τίτλο που λέει τι έχει, και οι Ειδοποιήσεις και η Αποστολή σε δικές τους σελίδες.' },
        { en: 'Every window in your theme: Settings, Contacts, Files, Statistics and a new message stand on the same background and glass as the main window.', el: 'Κάθε παράθυρο στο θέμα σου: οι Ρυθμίσεις, οι Επαφές, τα Αρχεία, τα Στατιστικά και το νέο μήνυμα έχουν το ίδιο φόντο και γυαλί με το κεντρικό παράθυρο.' },
        { en: 'Choose with the mouse: press on the empty part of the list and drag over the mail you want.', el: 'Επιλογή με το ποντίκι: πάτα στο κενό της λίστας και σύρε πάνω από τα mail που θες.' },
        { en: 'Liquid: flatter buttons, one even colour with a fine rim.', el: 'Liquid: πιο flat κουμπιά, ένα καθαρό χρώμα με λεπτό περίγραμμα.' },
      ] },
      { where: 'mac', items: [
        { en: 'Signed and checked by Apple: RoarMail opens on any Mac with no warning.', el: 'Υπογεγραμμένο και ελεγμένο από την Apple: το RoarMail ανοίγει σε κάθε Mac χωρίς προειδοποίηση.' },
      ] },
    ],
  },
]

const SEEN = 'roarmail-news-seen'
const seen = () => { try { return localStorage.getItem(SEEN) || '' } catch { return '' } }
const markSeen = () => { try { localStorage.setItem(SEEN, NEWS[0].id) } catch { /* private */ } }
const HERE: Where = window.roarmail?.platform === 'darwin' ? 'mac' : window.roarmail?.platform === 'win32' ? 'win' : 'all'
const itemsOf = (n: Release) => n.sections.flatMap((s) => s.items.map((i) => ({ ...i, w: s.where })))
const WORD: Record<Where, string> = { all: '', mac: 'Mac', win: 'Windows' }

function Line({ text, w, tag }: { text: string; w: Where; tag: boolean }) {
  const i = text.indexOf(': ')
  const head = i > 0 && i < 42 ? text.slice(0, i) : ''
  return (
    <li className="wn-i">
      {head ? <><b>{head}.</b> <span className="wn-d">{text.slice(i + 2, i + 3).toUpperCase() + text.slice(i + 3)}</span></> : <span className="wn-d">{text}</span>}
      {tag && w !== 'all' && <span className="wn-tag">{WORD[w]}</span>}
    </li>
  )
}

function Entry({ n, keep, tag }: { n: Release; keep: (w: Where) => boolean; tag: boolean }) {
  const list = itemsOf(n).filter((x) => keep(x.w))
  if (!list.length) return null
  const d = new Date(`${n.date}T12:00:00`)
  return (
    <section className="wn-entry">
      <div className="wn-date"><b>{n.id}</b><span>{d.toLocaleDateString(lang === 'el' ? 'el-GR' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}</span></div>
      <ul className="wn-tl">{list.map((x) => <Line key={x.en} text={lang === 'el' ? x.el : x.en} w={x.w} tag={tag} />)}</ul>
    </section>
  )
}

function WhereSeg({ where, setWhere }: { where: Where; setWhere: (w: Where) => void }) {
  return (
    <div className="wn-seg" role="tablist">
      {(['all', 'mac', 'win'] as Where[]).map((k) => (
        <button key={k} type="button" role="tab" aria-selected={where === k} className={where === k ? 'on' : ''} onClick={() => setWhere(k)}>{k === 'all' ? t.wn_all : WORD[k]}</button>
      ))}
    </div>
  )
}

/** the window, once after an update: the newest release, only what is for this computer */
export function WhatsNewHost() {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (/[?&]shot\b/.test(location.search) || seen() === NEWS[0].id) return undefined
    // once the app has settled, in sight, with no other window over it; tried again until it can show
    let tm = 0
    const tryOpen = () => {
      if (seen() === NEWS[0].id) return
      if (document.hidden || document.querySelector('.sheet-wrap, .lock-screen')) { tm = window.setTimeout(tryOpen, 1500); return }
      setOpen(true)
    }
    tm = window.setTimeout(tryOpen, 1500)
    return () => clearTimeout(tm)
  }, [])
  const close = () => { markSeen(); setOpen(false) }
  useEscape(close, open)
  if (!open) return null
  return (
    <div className="sheet-wrap" onMouseDown={(e) => { if (e.target === e.currentTarget) close() }}>
      <div className="sheet wn-sheet" tabIndex={-1}>
        <div className="row">
          <h1 className="grow">{t.pg_news}</h1>
          <button className="tool" title={t.done} onClick={close}><Icon name="close" /></button>
        </div>
        <div className="wn"><Entry n={NEWS[0]} keep={(w) => w === 'all' || HERE === 'all' || w === HERE} tag={false} /></div>
        <div className="wn-foot"><button className="pill primary wn-ok" onClick={close}>{t.wn_ok}</button></div>
      </div>
    </div>
  )
}

/** Settings > What's New: every release */
export function WhatsNewPage() {
  const [where, setWhere] = useState<Where>('all')
  useEffect(() => { markSeen() }, [])
  const shown = NEWS.filter((n) => itemsOf(n).some((x) => where === 'all' || x.w === where))
  return (
    <div className="wn wn-page">
      <WhereSeg where={where} setWhere={setWhere} />
      {shown.length ? shown.map((n) => <div key={n.id} className="panel wn-box"><Entry n={n} keep={(w) => where === 'all' || w === where} tag={where === 'all'} /></div>) : <p className="wn-none">{t.wn_none}</p>}
    </div>
  )
}
