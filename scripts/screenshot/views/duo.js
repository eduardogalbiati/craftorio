// Screenshot seed of the Duo screen (--view duo): the accepted Write & Review run that enriched #12
// (views/backlog.js demoEnrichRun).

const { demoEnrichRun } = require('./backlog');

function seed({ ws, project }) {
  demoEnrichRun(ws, project.id);
}

// #648: Write & Review left the menu (write-doc replaced it); the screen still opens an old run (#428)
const open = ({ js }) => js('showView("duo")');

module.exports = {
  open,
  seed,
};
