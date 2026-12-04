import {installPageObserver} from '../../packages/adapters/page-world';
import {installScanPageBridge,installResourcePageBridge} from '../../packages/scan';
installResourcePageBridge();
installScanPageBridge();
installPageObserver();
