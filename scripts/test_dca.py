import unittest
from unittest.mock import patch
import source
from run import simulate, START, period_index, low_index

class Tests(unittest.TestCase):
    def run_case(self, seq, repeat=True, inactive=False):
        self.book=[[0.]*1600 for _ in range(3)]
        return simulate([(START+i*3600,(o,h,o,o,1)) for i,o,h in seq],repeat,START+1600*3600,inactive,self.book)

    def test_period_index(self):
        bars = [(START + i*3600, (1, h, 1, close, v)) for i,h,close,v in [
            (0,10,2,1), (1,7,3,1), (2,12,4,1), (23,15,5,0),
            (24,9,6,1), (744,8,7,1), (745,8,1,1)]]
        highs, marks = period_index(bars)
        self.assertEqual(highs, [[START//3600+i, h] for i,h in [(0,10),(2,12),(744,8)]])
        self.assertEqual(marks, [['2023-01-01 02:00',4], ['2023-01-02 00:00',6],
                                 ['2023-02-01 01:00',1]])

    def test_running_lows(self):
        bars = [(START + i*3600, (1, 10, 1, close, vol)) for i,close,vol in [
            (0,7,1),(1,8,1),(2,5,1),(3,3,0),(744,9,1),(745,6,1)]]
        self.assertEqual(low_index(bars), [[START//3600+i,c] for i,c in [(0,7),(2,5),(744,9),(745,6)]])

    def test_tls(self):
        import ssl
        with patch.object(source,'urlopen') as request:
            source.get('https://data.binance.vision/')
            context=request.call_args.kwargs['context']
            self.assertTrue(context.check_hostname)
            self.assertEqual(context.verify_mode, ssl.CERT_REQUIRED)
            self.assertTrue(context.get_ca_certs())

    def test_weight(self):
        r=self.run_case([(0,100,120),(744,50,80),(745,60,87)])
        self.assertAlmostEqual(r['avg'],2000/30)
        self.assertEqual(r['realized'],600)
        self.assertEqual(self.book[0][746],-2000)

    def test_listing(self):
        r=self.run_case([(1,10,99),(744,10,11)])
        self.assertEqual(r['buys'],1)
        self.assertEqual(r['cycles'],0)

    def test_repeat(self):
        bars=[(0,10,13),(1,10,14),(744,10,14)]
        for repeat in (False,True):
            self.assertEqual(self.run_case(bars,repeat)['cycles'],1+repeat)

    def test_no_future_prices(self):
        a=[(0,100,110),(1,95,96),(2,120,130)]
        first=self.run_case(a)
        later=self.run_case(a+[(744,10000,10000)])
        self.assertEqual(first['events'],later['events'][:2])
        self.assertEqual(first['history'],later['history'])

    def test_zero_volume_and_missed_month(self):
        bars=[(START,(1,1,1,1,0)),(START+3600,(1,100,1,1,15))]
        r=simulate(bars,True,START+7200,False,[[0]*3 for _ in range(3)])
        self.assertEqual(r['state'],'Без входа')

    def test_sale_inside_entry_hour(self):
        r=self.run_case([(0,10,14),(1,10,15)])
        self.assertEqual(r['history'],[['2023-01-01 00:00',0,1]])
        self.assertEqual(r['pnl'],300)
        self.assertEqual(self.book[0][:2],[1000,-1000])

    def test_loss(self):
        r=self.run_case([(0,10,10),(1,4,5)],inactive=True)
        self.assertEqual((r['unrealized'],r['zero'],r['dd']),(-600,-1000,-60))

    def test_validate(self):
        log=[]
        a=[START*1000,1,1,1,1,1]
        self.assertEqual(len(source.validate([a,a,[START*1000000+7200000000,*a[1:]],[1001,*a[1:]]],START+9999,log)),2)
        self.assertEqual(len(log),3)

    def test_universe(self):
        def listing(prefix,folders=False):
            if folders: return [prefix+'OLDUSDT/',prefix+'NEWUSDT/',prefix+'NEWBTC/']
            return [prefix+'OLDUSDT-1h-2023-01.zip'] if 'monthly' in prefix else []
        with patch.object(source,'listing',listing),patch.object(source,'get',return_value=b'{"symbols":[{"symbol":"NEWUSDT","status":"TRADING"}]}'),patch.object(source,'archive',return_value=[[START*1000,1,1,1,1,1]]),patch.object(source.Path,'write_text'):
            self.assertEqual([(s,status) for s,b,status in source.sources(False,START+3600,{})],[('NEWUSDT','Торгуется'),('OLDUSDT','Неактивна')])

if __name__=='__main__': unittest.main()
