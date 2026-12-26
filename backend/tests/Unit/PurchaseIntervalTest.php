<?php

namespace Tests\Unit;

use App\Services\PurchaseIntervalService;
use Illuminate\Support\Carbon;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/**
 * D-278：購入日から普段の購入間隔を出す計算（中央値・規則的かどうか）。
 */
class PurchaseIntervalTest extends TestCase
{
    /**
     * 間隔（古い順）から、購入日の一覧を作る。
     *
     * @param  list<int>  $intervals
     * @return list<string>
     */
    private function days(array $intervals): array
    {
        $day = Carbon::parse('2026-01-05', 'Asia/Tokyo');
        $days = [$day->toDateString()];
        foreach ($intervals as $interval) {
            $day = $day->addDays($interval);
            $days[] = $day->toDateString();
        }

        return $days;
    }

    /**
     * @param  list<int>  $intervals
     */
    #[DataProvider('intervals')]
    public function test_購入間隔の中央値を0_5日刻みで出し、不規則なら出さない(array $intervals, ?float $expected): void
    {
        $days = $this->days($intervals);

        $this->assertSame($expected, PurchaseIntervalService::intervalOf($days));
        // 購入日の順番には左右されない
        $this->assertSame($expected, PurchaseIntervalService::intervalOf(array_reverse($days)));
    }

    /**
     * @return array<string, array{list<int>, float|null}>
     */
    public static function intervals(): array
    {
        return [
            '牛乳' => [[4, 5, 4, 4], 4.0],
            '卵' => [[7, 8, 6, 7], 7.0],
            '食パン（中央の2つの平均）' => [[3, 4, 3, 4], 3.5],
            '洗剤' => [[30, 35, 28, 32], 31.0],
            'トイレットペーパー' => [[25, 40, 30, 35], 32.5],
            '旅行で1回空いた牛乳' => [[4, 4, 20, 4], 4.0],
            '不定期の商品' => [[2, 30, 5, 60], null],
            '買う頻度が変わった' => [[14, 14, 7, 7, 7], 7.0],
            '間隔が5つより多ければ、新しい5つだけを使う' => [[30, 30, 30, 30, 4, 4, 5, 4, 4], 4.0],
            '間隔が2つで同じ' => [[4, 4], 4.0],
            '間隔が2つで1.5倍ちょうど' => [[4, 6], 5.0],
            '間隔が2つで1.5倍ちょうど（長いほうが先）' => [[6, 4], 5.0],
            '間隔が2つで1.5倍を超える' => [[4, 7], null],
            '間隔が2つで3倍' => [[4, 12], null],
            '間隔が2つで5倍' => [[4, 20], null],
            // 間隔が3つ以上：過半数が中央値の1.5分の1〜1.5倍（利用者が決めた）。3つなら、どれか2つが互いに1.5倍以内と同じ
            '間隔が3つでそろっている' => [[4, 5, 4], 4.0],
            '間隔が3つで1回だけ空いた' => [[4, 4, 20], 4.0],
            '間隔が3つでばらばら' => [[4, 12, 20], null],
            '間隔が3つ（卵）' => [[7, 8, 6], 7.0],
            '間隔が3つで、短い2つが1.5倍ちょうど' => [[4, 6, 20], 6.0],
            '間隔が3つで、長い2つが1.5倍ちょうど' => [[2, 10, 15], 10.0],
            '間隔が3つで、1.5倍をわずかに超える' => [[4, 7, 11], null],
            '間隔が3つで、中央値の0.5倍と2倍では足りない' => [[5, 10, 20], null],
            '間隔が3つで順番が違っても同じ' => [[20, 4, 4], 4.0],
            '間隔が4つでばらばら' => [[4, 8, 12, 20], null],
            '間隔が4つで、2つの周期に分かれる' => [[7, 7, 15, 15], null],
            '間隔が4つで、中央値の0.5倍と2倍では足りない' => [[5, 10, 10, 20], null],
            '間隔が4つで、中央値に近いのが2つだけ' => [[5, 8, 12, 100], null],
            '間隔が4つで、3つが中央値に近い' => [[8, 10, 12, 100], 11.0],
            '中央値の1.5分の1ちょうどは近いと数える' => [[4, 6, 6, 30], 6.0],
            '中央値の1.5分の1に届かない' => [[3, 6, 6, 30], null],
            '中央値の1.5倍ちょうどは近いと数える' => [[1, 6, 6, 9], 6.0],
            '中央値の1.5倍を超える' => [[1, 6, 6, 10], null],
            // 2つずつに分かれても、長いほうが2倍までなら、どれも中央値の1.5倍以内に入る
            '2つの周期がちょうど2倍' => [[7, 7, 14, 14], 10.5],
            'ちょうど半分は過半数ではない' => [[1, 10, 10, 100], null],
            '毎日' => [[1, 1, 1], 1.0],
            '間隔が1つ' => [[4], null],
            '購入日が1日だけ' => [[], null],
        ];
    }

    public function test_購入日がなければ出さない(): void
    {
        $this->assertNull(PurchaseIntervalService::intervalOf([]));
    }

    public function test_同じ日の複数回は1回に数える(): void
    {
        // 12/1・12/5 の2日だけなので足りない
        $this->assertNull(PurchaseIntervalService::intervalOf(['2026-12-01', '2026-12-05', '2026-12-05', '2026-12-05']));
        $this->assertSame(4.0, PurchaseIntervalService::intervalOf(['2026-12-01', '2026-12-05', '2026-12-05', '2026-12-09']));
    }

    public function test_月と年をまたいでも日数で数える(): void
    {
        $this->assertSame(31.0, PurchaseIntervalService::intervalOf(['2026-11-30', '2026-12-31', '2027-01-31']));
    }
}
